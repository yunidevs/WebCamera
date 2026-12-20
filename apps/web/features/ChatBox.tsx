"use client";

import { useEffect, useRef, useState } from "react";
import { SendHorizonal } from "lucide-react";
import { SOCKET_EVENTS } from "@vynk/shared";
import { useSocket } from "@/lib/socket";
import { useAuth } from "@/stores/auth";
import { useT } from "@/lib/i18n";
import { Avatar } from "@/components/Avatar";

export function ChatBox({ sessionId, privateSessionId }: { sessionId?: string; privateSessionId?: string }) {
  const socket = useSocket();
  const user = useAuth((s) => s.user);
  const { t } = useT();
  const [messages, setMessages] = useState<{ userId: string; displayName?: string; avatarUrl?: string | null; gender?: string | null; text: string; at: string }[]>([]);
  const [text, setText] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const room = sessionId ? `session:${sessionId}` : privateSessionId ? `psession:${privateSessionId}` : null;

  useEffect(() => {
    if (!socket || !room) return;
    const handler = (msg: { sessionId?: string; privateSessionId?: string; userId: string; displayName?: string; avatarUrl?: string | null; gender?: string | null; text: string; at: string }) => {
      if (sessionId && msg.sessionId !== sessionId) return;
      if (privateSessionId && msg.privateSessionId !== privateSessionId) return;
      setMessages((m) => [...m.slice(-100), msg]);
    };
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, handler);
    return () => { socket.off(SOCKET_EVENTS.CHAT_MESSAGE, handler); };
  }, [socket, sessionId, privateSessionId, room]);

  useEffect(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), [messages]);

  function send() {
    if (!socket || !text.trim() || !room) return;
    socket.emit(SOCKET_EVENTS.CHAT_MESSAGE, { sessionId, privateSessionId, text: text.trim() });
    setText("");
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-sm">
        {messages.length === 0 && (
          <p className="py-6 text-center text-sm text-text-faint">{t("chat.empty")}</p>
        )}
        {messages.map((m, i) => {
          const mine = m.userId === user?.id;
          return (
            <div key={i} className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
              {!mine && <Avatar src={m.avatarUrl} name={m.displayName} gender={m.gender} seed={m.userId} className="h-7 w-7 shrink-0 rounded-full" />}
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
                  mine
                    ? "rounded-br-md bg-primary text-white"
                    : "rounded-bl-md bg-surface-2 text-text"
                }`}
              >
                {!mine && (
                  <span className="mb-0.5 block text-[11px] font-semibold text-primary-light">
                    {m.displayName ?? t("common.user")}
                  </span>
                )}
                {m.text}
              </div>
              {mine && <Avatar src={user?.avatarUrl} name={user?.displayName} gender={user?.gender} seed={user?.id} className="h-7 w-7 shrink-0 rounded-full" />}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      <div className="flex items-center gap-2 border-t border-border p-2.5">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder={t("chat.messagePlaceholder")}
          className="focus-ring h-11 flex-1 rounded-full border border-border bg-surface-2 px-4 text-sm text-text transition-colors placeholder:text-text-faint focus:border-primary-light/60"
        />
        <button
          onClick={send}
          disabled={!text.trim()}
          aria-label={t("chat.send")}
          className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white transition hover:bg-primary-strong active:scale-95 disabled:opacity-40"
        >
          <SendHorizonal size={17} />
        </button>
      </div>
    </div>
  );
}
