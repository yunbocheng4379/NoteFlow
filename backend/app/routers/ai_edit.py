"""笔记富文本编辑器的 AI 润色/帮写接口。"""
import json
import uuid
from typing import Literal, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.auth.dependencies import get_current_user
from app.db.engine import get_db
from app.db.models.users import User
from app.services.ai_edit_service import ai_edit_stream
from app.utils.logger import get_logger
from app.utils.response import ResponseWrapper as R

logger = get_logger(__name__)
router = APIRouter()


class AiEditRequest(BaseModel):
    mode: Literal["polish", "write"]
    text: str = ""
    prompt: str = ""
    before: str = ""
    after: str = ""
    provider_id: str
    model_name: str
    task_id: Optional[str] = None
    # 单次请求上下文最大字符数（防止超长）
    max_context: int = Field(default=1500, ge=0, le=8000)


def _charge(user_id: int, model_name: str, note: str) -> tuple[Optional[str], object]:
    """与 chat 路由对齐的预扣电逻辑；成功返回 (billing_task_id, credits)，失败返回 (None, err)。"""
    from app.services.billing import pricing as billing_pricing, credit_ledger
    from app.services.billing.exceptions import InsufficientCreditError

    billing_task_id = f"ai_edit_{uuid.uuid4().hex}"
    db = next(get_db())
    try:
        required = billing_pricing.calculate_required_credits(db, model_name, 0)
        try:
            credit_ledger.consume(
                db,
                user_id=user_id,
                amount=required,
                task_id=billing_task_id,
                model_name=model_name,
                note=note,
            )
            db.commit()
            return billing_task_id, required
        except InsufficientCreditError as ic:
            db.rollback()
            return None, ic
        except Exception:
            db.rollback()
            raise
    finally:
        db.close()


def _refund(billing_task_id: str) -> None:
    if not billing_task_id:
        return
    from app.services.billing import credit_ledger

    db = next(get_db())
    try:
        credit_ledger.refund(db, task_id=billing_task_id)
        db.commit()
    except Exception as e:
        db.rollback()
        logger.error(f"AI 编辑失败退费异常 billing_task_id={billing_task_id}: {e}")
    finally:
        db.close()


@router.post("/note/ai_edit_stream")
def ai_edit_stream_endpoint(data: AiEditRequest, current_user: User = Depends(get_current_user)):
    """流式 AI 润色/帮写。SSE 事件：billing / delta / done / error。"""
    from app.services.billing.exceptions import InsufficientCreditError

    # 截断上下文，避免恶意或极长 payload 直接发给 LLM
    def _clip(s: str) -> str:
        s = s or ""
        if len(s) <= data.max_context:
            return s
        return s[-data.max_context:] if data.mode == "write" else s[: data.max_context]

    before = _clip(data.before)
    after = _clip(data.after)
    text = (data.text or "")[: 8000]  # 润色片段硬上限
    prompt = (data.prompt or "")[:1000]

    note_label = "AI 润色" if data.mode == "polish" else "AI 帮写"
    billing_task_id, meta = _charge(current_user.id, data.model_name, note_label)
    if billing_task_id is None:
        err_msg = meta.message if isinstance(meta, InsufficientCreditError) else "电力扣减失败，请稍后再试"

        def error_gen():
            yield f"data: {json.dumps({'type': 'error', 'message': err_msg}, ensure_ascii=False)}\n\n"

        return StreamingResponse(
            error_gen(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    credits_used = meta
    user_id = current_user.id

    def event_gen():
        got_any_delta = False
        failed = False
        try:
            yield f"data: {json.dumps({'type': 'billing', 'credits_used': credits_used}, ensure_ascii=False)}\n\n"
            for event in ai_edit_stream(
                mode=data.mode,
                text=text,
                prompt=prompt,
                before=before,
                after=after,
                provider_id=data.provider_id,
                model_name=data.model_name,
                user_id=user_id,
            ):
                if event.get("type") == "delta":
                    got_any_delta = True
                if event.get("type") == "error":
                    failed = True
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except ValueError as e:
            failed = True
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)}, ensure_ascii=False)}\n\n"
        except Exception as e:
            failed = True
            logger.error(f"AI 编辑流失败: {e}", exc_info=True)
            from app.utils.error_messages import translate_chat_error
            yield f"data: {json.dumps({'type': 'error', 'message': translate_chat_error(e)}, ensure_ascii=False)}\n\n"
        finally:
            # 和 chat 对齐：全程未产出 delta 才退款，否则按消费
            if failed and not got_any_delta:
                _refund(billing_task_id)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# 保留一个占位的健康检查，方便前端判断特性是否可用（可选）
@router.get("/note/ai_edit/ping")
def ai_edit_ping(current_user: User = Depends(get_current_user)):
    return R.success({"available": True})
