from fastapi import FastAPI

from .routers import note, provider, model, config, chat, auth, note_style, profile, notifications, admin_note_style, admin_content_moderation, export_note, share, feedback, billing, billing_notify, admin, admin_cookies, admin_notifications, admin_pricing, admin_credits, platform, update_logs, admin_update_logs, note_collection, flashcard, knowledge_base, assistant, cloud_drive, video_search, analytics, admin_analytics, admin_ai_usage, ai_edit


def create_app(lifespan) -> FastAPI:
    app = FastAPI(title="NoteFlow", lifespan=lifespan)
    app.include_router(note.router, prefix="/api")
    app.include_router(provider.router, prefix="/api")
    app.include_router(model.router, prefix="/api")
    app.include_router(config.router, prefix="/api")
    app.include_router(chat.router, prefix="/api")
    app.include_router(ai_edit.router, prefix="/api")
    app.include_router(auth.router, prefix="/api")
    app.include_router(note_style.router, prefix="/api")
    app.include_router(notifications.router, prefix="/api")
    app.include_router(admin_note_style.router, prefix="/api")
    app.include_router(admin_content_moderation.router, prefix="/api")
    app.include_router(profile.router, prefix="/api")
    app.include_router(export_note.router, prefix="/api")
    app.include_router(share.router, prefix="/api")
    app.include_router(feedback.router, prefix="/api")
    app.include_router(billing.router, prefix="/api")
    app.include_router(billing_notify.router, prefix="/api")
    app.include_router(admin.router, prefix="/api")
    app.include_router(admin_cookies.router, prefix="/api")
    app.include_router(admin_notifications.router, prefix="/api")
    app.include_router(admin_pricing.router, prefix="/api")
    app.include_router(admin_credits.router, prefix="/api")
    app.include_router(platform.router, prefix="/api")
    app.include_router(update_logs.router, prefix="/api")
    app.include_router(admin_update_logs.router, prefix="/api")
    app.include_router(note_collection.router, prefix="/api")
    app.include_router(flashcard.router, prefix="/api")
    app.include_router(knowledge_base.router, prefix="/api")
    app.include_router(assistant.router, prefix="/api")
    app.include_router(cloud_drive.router, prefix="/api")
    app.include_router(video_search.router, prefix="/api")
    app.include_router(analytics.router, prefix="/api")
    app.include_router(admin_analytics.router, prefix="/api")
    app.include_router(admin_ai_usage.router, prefix="/api")

    return app
