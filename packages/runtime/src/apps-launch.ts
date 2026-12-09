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

/**
 * Turn a listed app on when it is off. It mounts as it was listed, with its titles in the desk's
 * language (`app-title-messages.ts`): the core's answer has them as the manifest writes them.
 */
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
  return { ...info, enabled: app.enabled };
}
