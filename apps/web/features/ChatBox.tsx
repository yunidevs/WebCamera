"use client";

import { useEffect, useRef, useState } from "react";
import { SOCKET_EVENTS } from "@vynk/shared";
import { useSocket } from "@/lib/socket";
import { useAuth } from "@/stores/auth";

export function ChatBox({ sessionId, privateSessionId }: { sessionId?: string; privateSessionId?: string }) {
  const socket = useSocket();
  const user = useAuth((s) => s.user);
  const [messages, setMessages] = useState<{ userId: string; displayName?: string; text: string; at: string }[]>([]);
  const [text, setText] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const room = sessionId ? `session:${sessionId}` : privateSessionId ? `psession:${privateSessionId}` : null;

  useEffect(() => {
    if (!socket || !room) return;
    const handler = (msg: { sessionId?: string; privateSessionId?: string; userId: string; displayName?: string; text: string; at: string }) => {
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
    <div className="flex h-full flex-col rounded-xl border border-border bg-surface">
      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
        {messages.length === 0 && <p className="text-text-dim">No messages yet.</p>}
        {messages.map((m, i) => (
          <div key={i} className={m.userId === user?.id ? "text-right" : ""}>
            <span className="text-text-dim">{m.displayName ?? "User"}: </span>
            <span>{m.text}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div className="flex gap-2 border-t border-border p-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Message…"
          className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-base focus:border-primary focus:outline-none"
        />
        <button onClick={send} className="min-h-11 rounded-lg bg-primary px-4 text-sm text-white hover:bg-primary-light">Send</button>
      </div>
    </div>
  );
}
