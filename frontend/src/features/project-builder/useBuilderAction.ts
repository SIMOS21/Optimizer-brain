import { useEffect, useRef, useState } from "react";

export function useBuilderAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string>();
  const ticket = useRef(0),
    gate = useRef(false),
    controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      ticket.current++;
      controller.current?.abort();
    },
    [],
  );
  async function run<T>(
    work: (signal: AbortSignal) => Promise<T>,
    accept: (data: T) => void,
    reject?: (reason: unknown) => void,
  ) {
    if (gate.current) return;
    gate.current = true;
    setBusy(true);
    setError(undefined);
    const id = ++ticket.current;
    controller.current = new AbortController();
    try {
      const data = await work(controller.current.signal);
      if (id === ticket.current) accept(data);
    } catch (e) {
      if (
        id === ticket.current &&
        !(e instanceof DOMException && e.name === "AbortError")
      ) {
        setError(e instanceof Error ? e.message : "Opération refusée.");
        reject?.(e);
      }
    } finally {
      if (id === ticket.current) {
        gate.current = false;
        setBusy(false);
      }
    }
  }
  return { busy, error, setError, run };
}
