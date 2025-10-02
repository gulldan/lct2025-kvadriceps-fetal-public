import { afterEach, expect } from "bun:test";
import { cleanup } from "@testing-library/react";
import * as matchers from "@testing-library/jest-dom/matchers";
import { Window } from "happy-dom";
import { i18n } from "../shared/config/i18n";

expect.extend(matchers);

const windowInstance = new Window();
const { document } = windowInstance;

if (!document.body) {
  const body = document.createElement("body");
  document.documentElement.appendChild(body);
}

globalThis.window = windowInstance as unknown as Window & typeof globalThis;
globalThis.document = document;
globalThis.HTMLElement = windowInstance.HTMLElement;
globalThis.Node = windowInstance.Node;
globalThis.navigator = {
  language: "ru",
  languages: ["ru", "en"],
  userAgent: "happy-dom",
} as Navigator;

globalThis.localStorage = windowInstance.localStorage;
globalThis.sessionStorage = windowInstance.sessionStorage;

globalThis.matchMedia = (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
});

if (!("ResizeObserver" in globalThis)) {
  class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserver as unknown as typeof ResizeObserver;
}

void i18n.changeLanguage("ru");

afterEach(() => {
  cleanup();
});
