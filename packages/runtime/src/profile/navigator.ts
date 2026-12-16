// The navigator values a browser profile reports (docs/design/browser-profiles.md).
// chromium.ts and firefox.ts each export one; the window installs the process's profile
// once (platform.ts installNavigatorProfile), so no navigator member branches per call.

export interface NavigatorProfile {
  /** The user agent for the host's OS, used unless `settings.navigator.userAgent` is set. */
  readonly userAgent: string;
  /** navigator.appVersion for a user agent. */
  appVersion(userAgent: string): string;
  /** navigator.platform for a user agent. */
  platform(userAgent: string): string;
  readonly productSub: string;
  readonly vendor: string;
  /** Members only this profile's Navigator.prototype has, defined there once per process. */
  readonly members: PropertyDescriptorMap;
}

let navigatorBrand: (value: unknown) => boolean = () => false;

/** Whether `value` is a Navigator; profile members brand-check their receiver with it. */
export function isNavigator(value: unknown): boolean {
  return navigatorBrand(value);
}

/** Set once by platform.ts's Navigator, which profile modules can't import. */
export function setNavigatorBrand(check: (value: unknown) => boolean): void {
  navigatorBrand = check;
}

/** The host's desktop OS (Linux for any other), which picks every profile's default user agent. */
export function hostOS(): "darwin" | "linux" | "win32" {
  const os = (globalThis as { process?: { platform?: string } }).process?.platform;
  return os === "darwin" || os === "win32" ? os : "linux";
}

/**
 * The desktop OS a user agent names, or the host's when it names none: navigator.platform
 * and the other OS-derived members follow `settings.navigator.userAgent` when it is set.
 */
export function userAgentOS(userAgent: string): "darwin" | "linux" | "win32" {
  if (userAgent.includes("Windows")) {
    return "win32";
  }
  if (userAgent.includes("Macintosh")) {
    return "darwin";
  }
  if (userAgent.includes("Linux")) {
    return "linux";
  }
  return hostOS();
}
