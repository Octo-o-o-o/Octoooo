import { ApplicationError } from "../../shared/error.js";

export function assertOnlyKeys(
    value: Record<string, unknown>,
    allowed: string[],
  ): void {
    const allowedSet = new Set(allowed);
    if (Object.keys(value).some((key) => !allowedSet.has(key))) {
      throw new ApplicationError("消息含未知字段");
    }
  }

export function requireText(value: unknown, name: string, maxLength: number): string {
    if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
      throw new ApplicationError(`${name} 必须是 1-${maxLength} 字符文本`);
    }
    return value;
  }

export function requireInteger(value: unknown, name: string, min: number, max: number): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw new ApplicationError(`${name} 必须是 ${min}-${max} 的整数`);
    }
    return value;
  }

export function requireUuid(value: unknown, name: string): string {
    const result = optionalUuid(value, name);
    if (result === undefined) {
      throw new ApplicationError(`${name} 必填`);
    }
    return result;
  }

export function optionalUuid(value: unknown, name: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (
      typeof value !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      )
    ) {
      throw new ApplicationError(`${name} 必须是 UUID`);
    }
    return value;
  }
