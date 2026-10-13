export class SurfaceLifecycle {
  static foreground: (() => void) | null = null;
  static background: (() => void) | null = null;
  static notice: (() => void) | null = null;
}
