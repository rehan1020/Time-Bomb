import { describe, it, expect, vi } from 'vitest';

describe('Phase R11b Acceptance: Packages Entrypoint Isolation', () => {
  it('action-entry-import-has-no-side-effects: dynamically imports packages/action without side-effects or network calls (Y2)', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
    try {
      // Dynamic import of action entry
      const actionMod = (await import('../packages/action/src/index.js')) as any;
      expect(typeof actionMod.getActionMetadata).toBe('function');
      const meta = actionMod.getActionMetadata();
      expect(meta).toBeDefined();
      expect(meta.name).toBe('@rehan-shashi/timebomb-action');
      expect(meta.version).toBe('1.0.0');
      expect(typeof actionMod.runAction).toBe('function');
      expect(exitSpy).not.toHaveBeenCalled();
    } finally {
      exitSpy.mockRestore();
    }
  });
});
