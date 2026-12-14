import { UsageError } from "./errors.js";

/**
 * The questions the CLI may ask (the `rig new` interview, git consent, registry confirmation).
 * The CLI asks only when it has a prompter, which `bin.ts` provides only when stdin is a
 * terminal; tests inject a recording one.
 */
export interface Prompter {
  /** A yes/no question. */
  confirm(message: string, options: { readonly default: boolean }): Promise<boolean>;
  /** A line of text; `default` is returned for an empty answer. */
  input(
    message: string,
    options?: {
      readonly default?: string;
      readonly required?: boolean;
      readonly validate?: (value: string) => true | string;
    },
  ): Promise<string>;
  /** A secret, masked as it is typed. */
  password(message: string): Promise<string>;
  /** Any number of choices; returns the chosen values. */
  checkbox(
    message: string,
    choices: readonly {
      readonly name: string;
      readonly value: string;
      readonly checked?: boolean;
    }[],
  ): Promise<string[]>;
}

/** Inquirer throws this name when the user presses Ctrl+C at a prompt. */
function isPromptExit(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "ExitPromptError";
}

async function guarded<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (cause) {
    if (isPromptExit(cause)) {
      throw new UsageError("cancelled at the prompt; nothing was created");
    }
    throw cause;
  }
}

/** The terminal prompter, built on `@inquirer/prompts` (plan §3). */
export async function createInquirerPrompter(): Promise<Prompter> {
  const inquirer = await import("@inquirer/prompts");
  return {
    confirm: (message, options) =>
      guarded(() => inquirer.confirm({ message, default: options.default })),
    input: (message, options = {}) =>
      guarded(() =>
        inquirer.input({
          message,
          ...(options.default === undefined ? {} : { default: options.default }),
          ...(options.required === undefined ? {} : { required: options.required }),
          ...(options.validate === undefined ? {} : { validate: options.validate }),
        }),
      ),
    password: (message) => guarded(() => inquirer.password({ message, mask: "*" })),
    checkbox: (message, choices) =>
      guarded(() =>
        inquirer.checkbox({
          message,
          choices: choices.map((choice) => ({
            name: choice.name,
            value: choice.value,
            checked: choice.checked === true,
          })),
        }),
      ),
  };
}
