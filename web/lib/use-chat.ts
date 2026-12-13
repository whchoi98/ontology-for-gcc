"use client";

// One conversation with Cally over POST /api/chat (SSE). /chat, /cally and the
// station helper on the map all talk through this hook, so they stream, stop,
// fail and remember the same way.
//
//   const chat = useChat('cally');
//   <ChatThread messages={chat.messages} />
//   <ChatComposer chat={chat} />
//
// What the hook owns:
//   - the turn in flight (one at a time) and its stop button
//   - folding the stream into one assistant message: answer text, the notes the
//     model wrote before a tool call, the tool calls, guardrail findings, and
//     how the turn ended
//   - the context sent with the next question (`historyFrom`): only turns the
//     server finished with `end_turn`
//   - a new conversation when the department is switched in this document
//     (`ownSwitches`) — not when it changes in another tab
//
// Event vocabulary: api/routers/chat.py.

import { useCallback, useEffect, useRef, useState } from "react";
import { streamSSE } from "./api-client";
import { CHAT_MSG_MAX } from "./input-limits";
import { useActivePersona } from "./persona-context";
import type { Persona } from "./types";

export type GuardrailSource = "INPUT" | "OUTPUT";

export interface ToolCall {
  tool: string;
  input: unknown;
  /** Start of the tool's result, once it has returned. */
  summary?: string;
  done: boolean;
}

export interface GuardrailFinding {
  source: GuardrailSource;
  violations: string[];
  /** A policy blocked the text. `false` = sensitive values were masked. */
  blocked: boolean;
}

export interface UserMessage {
  id: number;
  role: "user";
  text: string;
}

export interface AssistantMessage {
  id: number;
  role: "assistant";
  /** The answer. While a turn runs: the text of the current model round. */
  text: string;
  /** What the model wrote before calling a tool ("조회하겠습니다"). */
  notes: string[];
  tools: ToolCall[];
  guardrail: GuardrailFinding[];
  /** Guardrail checks that could not run for this turn. */
  unchecked: GuardrailSource[];
  /** How the turn ended; unset while it runs. `end_turn` is a complete
   *  answer. Otherwise the server's stop reason (`max_tokens`, `refusal`,
   *  `guardrail_blocked`, `max_iterations`, `bedrock_error`, …), or
   *  `stopped` (stop button) / `error` (request failed) set here. */
  stopReason?: string;
  /** Sentence to show under an answer that did not end with `end_turn`. */
  note?: string;
}

export type ChatMessage = UserMessage | AssistantMessage;

export interface ChatTurn {
  role: "user" | "assistant";
  content: { text: string }[];
}

/** Question → answer pairs sent as context. The API keeps the last 40
 *  messages (`HISTORY_MAX_MESSAGES` in api/routers/chat.py). */
export const HISTORY_MAX_PAIRS = 20;

/** The context for the next question: completed pairs, oldest first. A turn
 *  that was blocked, cut short, refused, failed or stopped is left out — it
 *  must not be read back to the model as something that was said. */
export function historyFrom(messages: readonly ChatMessage[]): ChatTurn[] {
  const pairs: ChatTurn[][] = [];
  for (let i = 0; i + 1 < messages.length; i++) {
    const q = messages[i];
    const a = messages[i + 1];
    if (q.role !== "user" || a.role !== "assistant") continue;
    if (a.stopReason === "end_turn" && q.text.trim() && a.text.trim()) {
      pairs.push([
        { role: "user", content: [{ text: q.text }] },
        { role: "assistant", content: [{ text: a.text }] },
      ]);
    }
    i++; // this question's answer is consumed either way
  }
  return pairs.slice(-HISTORY_MAX_PAIRS).flat();
}

// The ten agent tools (TOOL_SPECS in api/services/agent.py), by what each does.
// tests/api/test_web_contract.py fails when a tool is added without a label.
const TOOL_LABELS: Record<string, string> = {
  memory_recall: "이전 대화 회상",
  neptune_subgraph: "그래프 관계 조회",
  semantic_search: "의미 검색",
  kb_lookup: "정책 문서 조회",
  customer_lookup: "고객 조회",
  cluster_predict: "클러스터 분포",
  nearest_stations: "주변 주유소 조회",
  campaign_simulator: "캠페인 시뮬레이션",
  lookalike_expand: "룩어라이크 확장",
  behavior_change_detect: "행동 변화 탐지",
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name;
}

// What the guardrail reports (infra-cdk/lib/ai-stack.ts): content filters and
// sensitive-information types.
const GUARDRAIL_LABELS: Record<string, string> = {
  SEXUAL: "성적 콘텐츠",
  VIOLENCE: "폭력",
  HATE: "혐오",
  INSULTS: "모욕",
  MISCONDUCT: "부적절 행위",
  PROMPT_ATTACK: "프롬프트 공격",
  PHONE: "전화번호",
  EMAIL: "이메일",
  CREDIT_DEBIT_CARD_NUMBER: "카드 번호",
  WORD_FILTER: "금칙어",
};

export function guardrailLabel(name: string): string {
  return GUARDRAIL_LABELS[name] ?? (name === "unknown" ? "정책" : name);
}

export interface Chat {
  messages: ChatMessage[];
  /** A turn is in flight. */
  streaming: boolean;
  /** Follow-up questions for the last complete answer. */
  followups: string[];
  /** The department the next question is asked as. */
  persona: Persona;
  /** Sends a question. Ignored while a turn is in flight or when blank. */
  send: (text: string) => void;
  /** Stops the turn in flight. What has arrived stays on screen. */
  stop: () => void;
  /** Stops and starts a new conversation (new session id). */
  reset: () => void;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function newSessionId(prefix: string): string {
  const id = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${id}`;
}

/** @param sessionPrefix Names the surface in the AgentCore Memory session id
 *  (`chat`, `cally`, `station`). */
export function useChat(sessionPrefix: string): Chat {
  const { active, ownSwitches } = useActivePersona();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [followups, setFollowups] = useState<string[]>([]);

  // The controller of the turn that may still update the conversation.
  // `reset()` and unmount clear it, which retires the turn.
  const current = useRef<AbortController | null>(null);
  const session = useRef<string>("");
  const nextId = useRef(1);
  // What `send` reads: the conversation and department as of the last render.
  const latest = useRef({ messages, active });
  latest.current = { messages, active };

  const reset = useCallback(() => {
    current.current?.abort();
    current.current = null;
    session.current = newSessionId(sessionPrefix);
    setMessages([]);
    setFollowups([]);
    setStreaming(false);
  }, [sessionPrefix]);

  // A department switch made here starts a new conversation. A switch made in
  // another tab only changes `active`: the next question is asked as the new
  // department and the answer in flight is left alone.
  useEffect(() => {
    reset();
  }, [ownSwitches, reset]);

  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, []);

  const stop = useCallback(() => {
    current.current?.abort();
  }, []);

  const send = useCallback((text: string) => {
    const question = text.trim().slice(0, CHAT_MSG_MAX);
    if (!question || current.current) return;
    const ctrl = new AbortController();
    current.current = ctrl;
    const mine = () => current.current === ctrl;

    if (!session.current) session.current = newSessionId(sessionPrefix);
    const body = {
      message: question,
      persona_id: latest.current.active,
      session_id: session.current,
      history: historyFrom(latest.current.messages),
    };

    const user: UserMessage = { id: nextId.current++, role: "user", text: question };
    let draft: AssistantMessage = {
      id: nextId.current++, role: "assistant", text: "", notes: [], tools: [], guardrail: [], unchecked: [],
    };
    const patch = (next: AssistantMessage) => {
      draft = next;
      setMessages((m) => m.map((x) => (x.id === next.id ? next : x)));
    };
    const closeTools = (tools: ToolCall[]) => tools.map((t) => (t.done ? t : { ...t, done: true }));

    setMessages((m) => [...m, user, draft]);
    setFollowups([]);
    setStreaming(true);

    void (async () => {
      for await (const ev of streamSSE<Record<string, unknown>>("/chat", body, ctrl.signal)) {
        if (!mine()) return;
        const d = ev.data ?? {};

        if (ev.type === "delta") {
          if (typeof d.text === "string" && d.text) patch({ ...draft, text: draft.text + d.text });
        } else if (ev.type === "log") {
          if (typeof d.tool_call === "string") {
            // Text before a tool call is a progress note, not the answer.
            const note = draft.text.trim();
            patch({
              ...draft,
              text: "",
              notes: note ? [...draft.notes, note] : draft.notes,
              tools: [...draft.tools, { tool: d.tool_call, input: d.input, done: false }],
            });
          } else if (typeof d.tool_result === "string") {
            const i = draft.tools.findIndex((t) => !t.done && t.tool === d.tool_result);
            if (i >= 0) {
              const tools = draft.tools.slice();
              tools[i] = {
                ...tools[i],
                done: true,
                summary: typeof d.output_summary === "string" ? d.output_summary : undefined,
              };
              patch({ ...draft, tools });
            }
          } else if (d.guardrail === "INPUT" || d.guardrail === "OUTPUT") {
            patch({
              ...draft,
              guardrail: [...draft.guardrail, {
                source: d.guardrail, violations: strings(d.violations), blocked: d.blocked === true,
              }],
            });
          } else if (d.guardrail_error === "INPUT" || d.guardrail_error === "OUTPUT") {
            patch({ ...draft, unchecked: [...draft.unchecked, d.guardrail_error] });
          }
          // `bedrock_error`: the result event carries the stop reason and its sentence.
        } else if (ev.type === "result") {
          const stopReason = typeof d.stop_reason === "string" && d.stop_reason ? d.stop_reason : "unknown";
          const answer = typeof d.final_text === "string" ? d.final_text : draft.text;
          // A turn that ran out of tool rounds ends on a note: don't show it twice.
          const last = draft.notes[draft.notes.length - 1];
          const notes = last !== undefined && last === answer.trim() ? draft.notes.slice(0, -1) : draft.notes;
          patch({
            ...draft,
            text: answer,
            notes,
            tools: closeTools(draft.tools),
            stopReason,
            note: typeof d.stop_note === "string" && d.stop_note ? d.stop_note : undefined,
          });
          if (stopReason === "end_turn") setFollowups(strings(d.suggested_followups));
        } else if (ev.type === "final" && d.ok === false && !draft.stopReason) {
          // Stopped, or the request failed. What arrived before stays.
          const aborted = d.aborted === true;
          patch({
            ...draft,
            tools: closeTools(draft.tools),
            stopReason: aborted ? "stopped" : "error",
            note: aborted
              ? "답변을 중단했습니다"
              : (typeof d.error === "string" && d.error ? d.error : "요청을 처리하지 못했습니다"),
          });
        }
      }

      if (!mine()) return;
      if (!draft.stopReason) {
        patch({ ...draft, tools: closeTools(draft.tools), stopReason: "error", note: "응답이 끝나기 전에 연결이 닫혔습니다" });
      }
      current.current = null;
      setStreaming(false);
    })();
  }, [sessionPrefix]);

  return { messages, streaming, followups, persona: active, send, stop, reset };
}
