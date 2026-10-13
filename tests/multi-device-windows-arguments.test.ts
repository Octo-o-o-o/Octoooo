import { test, expect } from "vitest";
import { windowsArgument } from "../apps/agent-host/src/windows-native-process.js";
test("Windows direct CreateProcess arguments preserve trailing backslashes, spaces and quotes without a shell", () => {
  expect(windowsArgument("")).toBe('""'); expect(windowsArgument("two words")).toBe('"two words"'); expect(windowsArgument('say "hello"')).toBe('"say \\"hello\\""'); expect(windowsArgument("C:\\task space\\")).toBe('"C:\\task space\\\\"'); expect(windowsArgument("$()&|%")).toBe('"$()&|%"');
  expect(() => windowsArgument("a\0b")).toThrow("INVALID_REQUEST"); expect(() => windowsArgument("a\nb")).toThrow("INVALID_REQUEST");
});
