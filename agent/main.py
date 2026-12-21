"""The UnderCover Agent."""

import json
import os
from typing import Any

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AnyMessage, ToolMessage
from langchain_openai import ChatOpenAI
from pydantic import SecretStr

from agent.tools import get, post, refusal, tools_for

load_dotenv(override=True)

OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_MODEL = "openai/gpt-6-luna"
MAX_STEPS = 50


def model() -> ChatOpenAI:
    """Return the model named in MODEL_NAME, or GPT-6 Luna by default."""
    name = os.getenv("MODEL_NAME")
    return ChatOpenAI(
        model=name or DEFAULT_MODEL,
        base_url=OPENROUTER_BASE_URL,
        api_key=SecretStr(os.environ["OPENROUTER_API_KEY"]),
        reasoning_effort=None if name else "low",
    )


def steps_in(message: AnyMessage) -> list[dict[str, str]]:
    """Return the steps that a message from the agent's work shows."""
    if isinstance(message, ToolMessage):
        name = message.name or "tool"
        return [{"kind": "tool_result", "name": name, "content": message.text}]
    steps = []
    if message.text:
        steps.append({"kind": "message", "name": "agent", "content": message.text})
    if isinstance(message, AIMessage):
        steps += [
            {
                "kind": "tool_call",
                "name": call["name"],
                "content": json.dumps(call["args"]),
            }
            for call in message.tool_calls
        ]
    return steps


def run(
    claim_id: str, thread_id: str, llm: BaseChatModel | None = None
) -> dict[str, Any]:
    """Run the agent on one claim and return the claim as the agent leaves it."""
    claim_path = f"/api/claims/{claim_id}"
    started = post(f"{claim_path}/start", {"thread_id": thread_id})
    if started.is_error:
        raise RuntimeError(refusal(started))
    agent = create_agent(
        llm or model(),
        tools=tools_for(started.json()),
        system_prompt=get("/api/instructions")["text"],
    )
    updates = agent.stream(
        {"messages": [{"role": "user", "content": f"Work claim {claim_id}."}]},
        config={
            "configurable": {"thread_id": thread_id},
            "recursion_limit": MAX_STEPS,
        },
        stream_mode="updates",
    )
    for update in updates:
        for node in update.values():
            for message in node["messages"]:
                for step in steps_in(message):
                    post(f"{claim_path}/steps", step).raise_for_status()
    return get(claim_path)
