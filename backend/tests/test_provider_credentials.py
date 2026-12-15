from types import SimpleNamespace

from app.services import provider


def test_public_provider_catalog_masks_credentials(monkeypatch):
    row = SimpleNamespace(
        id="provider-id",
        name="Provider",
        logo="custom",
        type="openai",
        enabled=1,
        base_url="https://example.test",
        api_key="test-credential-1234",
        created_at=None,
    )
    monkeypatch.setattr(provider, "get_all_providers", lambda: [row])

    public = provider.ProviderService.get_all_providers_safe()
    assert public[0]["id"] == row.id
    assert public[0]["api_key"] == "test" + "*" * len("-credential-") + "1234"
    assert row.api_key == "test-credential-1234"


def test_eight_character_credentials_are_fully_masked():
    assert provider.ProviderService.mask_key("12345678") == "********"
