import { createContext, useContext, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export type FormBuffers = Record<string, unknown>;
export const BufferContext = createContext<{
  values: FormBuffers;
  write: (name: string, value: unknown) => void;
  patch: (name: string, field: string, value: unknown) => void;
} | null>(null);

/** Names are fixed by each typed form, never supplied by a server expression. */
export function useBufferedState<T>(
  name: string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>] {
  const context = useContext(BufferContext);
  // Payloads are checked by the server and generated AJV schema before restoration.
  // This generic boundary only pairs a fixed form namespace with its own state type.
  const [value, setValue] = useState<T>(
    () => (context?.values[name] as T | undefined) ?? initial,
  );
  const current = useRef(value);
  function set(next: SetStateAction<T>) {
    const updated =
      typeof next === "function"
        ? (next as (p: T) => T)(current.current)
        : next;
    current.current = updated;
    setValue(updated);
    context?.write(name, updated);
  }
  return [value, set];
}

export function useBufferedField<T>(
  name: string,
  field: string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>] {
  const context = useContext(BufferContext);
  const stored = context?.values[name] as Record<string, unknown> | undefined;
  const [value, setValue] = useState<T>(
    () => (stored?.[field] as T | undefined) ?? initial,
  );
  const current = useRef(value);
  function set(next: SetStateAction<T>) {
    const updated =
      typeof next === "function"
        ? (next as (p: T) => T)(current.current)
        : next;
    current.current = updated;
    setValue(updated);
    context?.patch(name, field, updated);
  }
  return [value, set];
}
