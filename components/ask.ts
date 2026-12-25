/** A question before something that cannot be undone. `ask` waits for the answer; Confirm.tsx shows it. */
export interface Question {
  title: string;
  text?: string;
  /** Says what will happen: "Usuń termin", never "OK". */
  yes: string;
  no?: string;
  danger?: boolean;
}

type Asked = Question & { answer: (yes: boolean) => void };

let show: ((q: Asked) => void) | undefined;

export const onAsk = (fn: typeof show) => {
  show = fn;
};

export const ask = (q: Question): Promise<boolean> => new Promise((resolve) => (show ? show({ ...q, answer: resolve }) : resolve(false)));

export type { Asked };
