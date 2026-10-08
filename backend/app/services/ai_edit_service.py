"""轻量 AI 文本编辑服务：润色与帮写。

不走 vector store 与 Tool loop：只拿选中的文本/光标附近的上下文直接请求 LLM，
以 SSE 风格 yield 事件给路由层。路由层负责电力扣减/退款。
"""
from __future__ import annotations

import uuid
from typing import Iterator, Literal, Optional

from app.gpt.gpt_factory import GPTFactory
from app.services.ai_usage_service import AIUsageRecorder
from app.models.model_config import ModelConfig
from app.services.provider import ProviderService
from app.utils.logger import get_logger

logger = get_logger(__name__)

AiEditMode = Literal["polish", "write"]

POLISH_SYSTEM = (
    "你是一位中文写作助手。任务：对用户选中的笔记片段进行润色改写。"
    "严格遵守："
    "1) 保持原意、长度相近；"
    "2) 保留 Markdown 标记（标题 / 列表 / 代码块 / 链接 / 图片）与结构；"
    "3) 只输出改写后的 Markdown 片段，不要加任何解释、前言或代码块包裹；"
    "4) 若选中内容是代码块，仅润色注释与可读性，不改变语义。"
)

WRITE_SYSTEM = (
    "你是一位中文写作助手。任务：在用户光标处续写或按指令生成一段 Markdown 内容。"
    "严格遵守："
    "1) 风格与前文保持一致；"
    "2) 直接输出要插入的 Markdown 片段，不要加任何解释、前言或代码块包裹；"
    "3) 控制在用户要求的长度；若未指定，默认 1-3 段。"
)


def _build_polish_messages(text: str, prompt: Optional[str], before: str, after: str) -> list[dict]:
    user = []
    if prompt:
        user.append(f"润色要求：{prompt}")
    if before or after:
        user.append(
            "周围上下文（仅供理解衔接，不要改写）：\n"
            f"[前文] {before}\n[后文] {after}"
        )
    user.append("需要润色的片段：\n" + text)
    return [
        {"role": "system", "content": POLISH_SYSTEM},
        {"role": "user", "content": "\n\n".join(user)},
    ]


def _build_write_messages(prompt: str, before: str, after: str) -> list[dict]:
    user_parts = []
    if before:
        user_parts.append(f"[光标前的内容]\n{before}")
    if after:
        user_parts.append(f"[光标后的内容]\n{after}")
    user_parts.append("请在光标处插入新内容。要求：" + (prompt or "延续前文自然续写"))
    return [
        {"role": "system", "content": WRITE_SYSTEM},
        {"role": "user", "content": "\n\n".join(user_parts)},
    ]


def ai_edit_stream(
    *,
    mode: AiEditMode,
    text: str,
    prompt: str,
    before: str,
    after: str,
    provider_id: str,
    model_name: str,
    user_id: Optional[int] = None,
) -> Iterator[dict]:
    """流式返回事件：{type:'delta'|'done'|'error', ...}"""
    provider = ProviderService.get_provider_by_id(provider_id)
    if not provider:
        raise ValueError(f"未找到模型供应商: {provider_id}")

    if mode == "polish":
        if not text.strip():
            raise ValueError("润色内容为空")
        messages = _build_polish_messages(text, prompt, before, after)
        operation = "ai_polish"
    elif mode == "write":
        messages = _build_write_messages(prompt, before, after)
        operation = "ai_write"
    else:
        raise ValueError(f"未知模式: {mode}")

    config = ModelConfig(
        api_key=provider["api_key"],
        base_url=provider["base_url"],
        model_name=model_name,
        provider=provider["type"],
        name=provider["name"],
    )
    gpt = GPTFactory.from_config(
        config,
        user_id=user_id,
        provider_id=provider_id,
        usage_context={
            "scene": "workbench_note_edit",
            "operation": operation,
            "resource_type": "note",
            "resource_id": "",
        },
    )

    usage_context = dict(getattr(gpt, "usage_context", {}))
    usage_context.update({
        "trace_id": f"ai-edit-{uuid.uuid4().hex}",
        "attempt_no": 1,
        "request_mode": "stream",
    })

    kwargs = dict(model=gpt.model, messages=messages, temperature=0.7, stream=True)

    try:
        completion = AIUsageRecorder().record_stream_sync(
            usage_context,
            messages,
            lambda: gpt.client.chat.completions.create(**kwargs),
        )
        for piece in completion:
            choices = getattr(piece, "choices", None)
            if not choices:
                continue
            delta = choices[0].delta
            text_piece = getattr(delta, "content", None)
            if text_piece:
                yield {"type": "delta", "content": text_piece}
        yield {"type": "done"}
    except Exception as e:
        logger.error(f"AI 文本编辑失败 mode={mode}: {e}", exc_info=True)
        from app.utils.error_messages import translate_chat_error
        yield {"type": "error", "message": translate_chat_error(e)}
