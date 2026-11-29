import type { AppInfo, BridgeClient } from "@endue-ai/bridge";

export const MANAGE_APPS = { permission: "app:manage" } as const;

export interface LaunchAppOptions {
  waitForReady?: boolean;
  mayEnable?: () => Promise<void>;
  automatic?: boolean;
  background?: boolean;
}

export function hasSurface(info: AppInfo, native: boolean | undefined): boolean {
  const kind = info.manifest?.kind;
  return info.status === "ready" && (kind === "ui" || (kind === "native" && native === true));
}

export async function enableForLaunch(
  bridge: BridgeClient,
  info: AppInfo,
  { automatic, mayEnable }: LaunchAppOptions,
): Promise<AppInfo> {
  if (info.enabled) return info;
  if (automatic && !info.autoStart) throw new Error(`${info.id} is turned off`);
  await mayEnable?.();
  const { app } = await bridge.call("app.setEnabled", {
    app: info.id,
    enabled: true,
    ...(automatic ? { automatic } : {}),
    scope: MANAGE_APPS,
  });
  return app;
}
