import type { Dispatch, ReactNode, SetStateAction } from "react";
import { BufferContext, type FormBuffers } from "./buffer-state";
export type { FormBuffers } from "./buffer-state";

export function FormBufferProvider({
  values,
  change,
  children,
}: {
  values: FormBuffers;
  change: Dispatch<SetStateAction<FormBuffers>>;
  children: ReactNode;
}) {
  return (
    <BufferContext.Provider
      value={{
        values,
        write: (name, value) => change((p) => ({ ...p, [name]: value })),
        patch: (name, field, value) =>
          change((p) => ({
            ...p,
            [name]: {
              ...(p[name] as Record<string, unknown> | undefined),
              [field]: value,
            },
          })),
      }}
    >
      {children}
    </BufferContext.Provider>
  );
}
