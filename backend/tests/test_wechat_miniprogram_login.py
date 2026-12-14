"""微信小程序登录服务的隔离测试。"""

import logging

from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.db.init_db  # noqa: F401
from app.db.engine import Base
from app.db.models.users import User
from main import app as fastapi_app


def test_wechat_login_request_logs_redact_secret_and_code():
    from app.services.wechat_miniprogram import _WechatLoginLogFilter

    record = logging.LogRecord(
        "httpx", logging.INFO, __file__, 0,
        'HTTP Request: %s %s "HTTP/1.1 200 OK"',
        ("GET", "https://api.weixin.qq.com/sns/jscode2session?appid=test-app&secret=TEST_SECRET&js_code=TEST_CODE&grant_type=authorization_code"),
        None,
    )
    assert _WechatLoginLogFilter().filter(record)
    assert "TEST_SECRET" not in record.getMessage()
    assert "TEST_CODE" not in record.getMessage()
    assert "appid=test-app" in record.getMessage()


client = TestClient(fastapi_app)
test_engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestSession = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture(scope="module", autouse=True)
def create_test_tables():
    Base.metadata.create_all(bind=test_engine)
    yield


@pytest.fixture
def db():
    session = TestSession()
    created_ids = []
    try:
        yield session, created_ids
    finally:
        if created_ids:
            session.query(User).filter(User.id.in_(created_ids)).delete(synchronize_session=False)
            session.commit()
        session.close()


def _new_username(prefix: str) -> str:
    return f"{prefix}_{datetime.now().strftime('%H%M%S%f')}"


class FakeRedis:
    def __init__(self):
        self.values = {}

    def set(self, key, value, ex=None, nx=False):
        if nx and key in self.values:
            return False
        self.values[key] = value
        return True

    def get(self, key):
        return self.values.get(key)

    def delete(self, key):
        return int(self.values.pop(key, None) is not None)

    def getdel(self, key):
        return self.values.pop(key, None)

    def eval(self, script, keys, key):
        state = self.get(key)
        if state and state.startswith("pending:"):
            self.set(key, "processing")
            return state.split(":", 1)[1]
        return None

    def pipeline(self, transaction=True):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def execute(self):
        pass


@pytest.fixture
def bridge(monkeypatch):
    from app.routers import auth as auth_router

    store = FakeRedis()
    monkeypatch.setattr(auth_router, "get_redis", lambda: store)

    async def fake_qr_bytes(state):
        assert state
        return b"fake-png"

    monkeypatch.setattr(auth_router, "_wechat_mini_qr_bytes", fake_qr_bytes, raising=False)
    return store


def test_find_or_create_matches_existing_openid(db):
    from app.services.wechat_miniprogram import find_or_create_wechat_user

    session, created_ids = db
    user = User(username=_new_username("mini_openid"), wechat_openid="openid-existing")
    session.add(user)
    session.commit()
    session.refresh(user)
    created_ids.append(user.id)

    matched, is_new = find_or_create_wechat_user(session, "openid-existing", None)

    assert matched.id == user.id
    assert is_new is False


def test_find_or_create_matches_unionid_and_fills_openid(db):
    from app.services.wechat_miniprogram import find_or_create_wechat_user

    session, created_ids = db
    user = User(username=_new_username("mini_unionid"), wechat_unionid="union-existing")
    session.add(user)
    session.commit()
    session.refresh(user)
    created_ids.append(user.id)

    matched, is_new = find_or_create_wechat_user(session, "openid-from-mini", "union-existing")

    assert matched.id == user.id
    assert matched.wechat_openid == "openid-from-mini"
    assert is_new is False


def test_find_or_create_creates_new_user_and_runs_registration_hooks(db, monkeypatch):
    from app.services import billing
    from app.services.wechat_miniprogram import find_or_create_wechat_user

    session, created_ids = db
    monkeypatch.setattr(billing.referral_service, "generate_referral_code", lambda db, user_id: None)
    monkeypatch.setattr(billing.credit_ledger, "grant", lambda *args, **kwargs: None)

    user, is_new = find_or_create_wechat_user(session, "openid-new", None)
    created_ids.append(user.id)

    assert is_new is True
    assert user.wechat_openid == "openid-new"
    assert user.username.startswith("wx_openid-new")


@pytest.mark.asyncio
async def test_wechat_code_to_session_raises_on_wechat_error(monkeypatch):
    import httpx
    from app.services.wechat_miniprogram import WechatMiniProgramError, wechat_code_to_session

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"errcode": 40029, "errmsg": "code been used"}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, *args, **kwargs):
            return FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    monkeypatch.setenv("WECHAT_MP_APPID", "wx-test-appid")
    monkeypatch.setenv("WECHAT_MP_SECRET", "test-secret")

    with pytest.raises(WechatMiniProgramError, match="code been used"):
        await wechat_code_to_session("temporary-code")


def test_pc_qr_creates_pending_state(bridge):
    response = client.get("/api/auth/wechat/mini/qr")

    assert response.status_code == 200
    payload = response.json()["data"]
    assert len(payload["state"]) == 32
    assert payload["qr_image"].startswith("data:image/png;base64,")
    assert len(payload["verifier"]) == 32
    assert payload["verifier"] != payload["state"]
    pending = bridge.get(f"wechat:mini:pc:state:{payload['state']}")
    assert pending.startswith("pending:")
    assert payload["verifier"] not in pending


def test_pc_bridge_transitions_and_exchange_is_one_time(bridge, db, monkeypatch):
    from app.routers import auth as auth_router
    from app.services import wechat_miniprogram

    session, created_ids = db
    user = User(username=_new_username("bridge"), wechat_openid="bridge-openid")
    session.add(user)
    session.commit()
    created_ids.append(user.id)
    monkeypatch.setitem(fastapi_app.dependency_overrides, auth_router.get_db, lambda: session)

    async def fake_identity(code):
        assert code in ("phone-code", "temporary-code")
        return {"openid": "bridge-openid", "unionid": None}

    monkeypatch.setattr(wechat_miniprogram, "wechat_code_to_session", fake_identity)
    mini = client.post("/api/auth/wechat-login", json={"code": "phone-code"}).json()["data"]
    qr_payload = client.get("/api/auth/wechat/mini/qr").json()["data"]
    state = qr_payload["state"]

    pending = client.get(f"/api/auth/wechat/mini/status?state={state}")
    assert pending.json()["data"] == {"status": "pending"}

    complete = client.post(
        "/api/auth/wechat/mini/complete",
        json={"state": state, "code": "temporary-code"},
    )
    assert complete.json()["data"] == {"completed": True}

    ready = client.get(f"/api/auth/wechat/mini/status?state={state}")
    assert ready.json()["data"] == {"status": "ready"}

    tampered = client.post("/api/auth/wechat/mini/exchange", json={"state": state, "verifier": state})
    assert tampered.json()["data"] is None

    credentials = {"state": state, "verifier": qr_payload["verifier"]}
    exchange = client.post("/api/auth/wechat/mini/exchange", json=credentials)
    assert exchange.json()["data"]["token"]
    assert exchange.json()["data"]["user"]["id"] == mini["user"]["id"] == user.id
    assert exchange.json()["data"]["is_new"] is False

    second = client.post("/api/auth/wechat/mini/exchange", json=credentials)
    assert second.json()["code"] != 0


def test_pc_bridge_rejects_consumed_state(bridge):
    qr_payload = client.get("/api/auth/wechat/mini/qr").json()["data"]
    state = qr_payload["state"]
    bridge.delete(f"wechat:mini:pc:state:{state}")

    response = client.post(
        "/api/auth/wechat/mini/complete",
        json={"state": state, "code": "temporary-code"},
    )

    assert response.json()["code"] != 0


@pytest.mark.parametrize("already_linked", [False, True])
def test_link_wechat_respects_account_ownership(db, monkeypatch, already_linked):
    from app.routers import auth as auth_router

    session, created_ids = db
    user = User(username=_new_username("account"))
    other = User(username=_new_username("other"), wechat_openid="link-openid" if already_linked else None)
    session.add_all([user, other])
    session.commit()
    created_ids.extend([user.id, other.id])
    monkeypatch.setitem(fastapi_app.dependency_overrides, auth_router.get_db, lambda: session)
    monkeypatch.setitem(fastapi_app.dependency_overrides, auth_router.get_current_user, lambda: user)

    async def fake_identity(code):
        assert code == "link-code"
        return {"openid": "link-openid", "unionid": None}

    monkeypatch.setattr(auth_router, "wechat_code_to_session", fake_identity)
    result = client.post("/api/auth/wechat/link", json={"code": "link-code"}).json()
    session.refresh(user)
    session.refresh(other)
    if already_linked:
        assert result["code"] != 0
        assert user.wechat_openid is None and other.wechat_openid == "link-openid"
    else:
        assert result["data"]["wechat_linked"] is True
        assert result["data"]["id"] == user.id
        assert user.wechat_openid == "link-openid" and other.wechat_openid is None
