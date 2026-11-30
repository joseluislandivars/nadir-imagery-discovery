export const LOCATION_TIMEOUT_MS = 15_000;

export type LocationPoint = { lng: number; lat: number };

export function locationFailureMessage(kind: "unsupported" | "denied" | "timeout" | "unavailable"): string {
  if (kind === "unsupported") return "This browser does not share location. Draw an area or type a place instead.";
  if (kind === "timeout") return "Finding your location timed out. Try again, or draw an area or type a place.";
  if (kind === "unavailable") return "Your position is unavailable right now. Draw an area or type a place instead.";
  return "Location is blocked by your browser or device. On a Mac, turn Safari on under System Settings > Privacy & Security > Location Services, then choose Safari > Settings > Websites > Location > Ask. On iPhone, choose Settings > Privacy & Security > Location Services > Safari Websites > Ask Next Time. You can draw an area or type a place instead.";
}

type PermissionStatusLike = { state: "granted" | "denied" | "prompt" };

type LocationSources = {
  geolocation?: Geolocation | null;
  permissions?: { query: (descriptor: { name: "geolocation" }) => Promise<PermissionStatusLike> } | null;
};

/**
 * Call this directly from the location button's click handler.
 * getCurrentPosition has to run in that same turn or Safari will not show its prompt.
 * The permission query is started first, and a denied result replaces the bare error.
 */
export function requestDeviceLocation(
  onPoint: (point: LocationPoint) => void,
  onError: (message: string) => void,
  sources?: LocationSources,
): void {
  const geolocation = sources?.geolocation === undefined ? navigator.geolocation : sources.geolocation;
  const permissions = sources?.permissions === undefined ? navigator.permissions : sources.permissions;
  if (!geolocation) {
    onError(locationFailureMessage("unsupported"));
    return;
  }

  let settled = false;
  const fail = (kind: "denied" | "timeout" | "unavailable") => {
    if (settled) return;
    settled = true;
    onError(locationFailureMessage(kind));
  };

  if (permissions?.query) {
    void permissions.query({ name: "geolocation" }).then((status) => {
      if (status.state === "denied") fail("denied");
    }).catch(() => undefined);
  }

  geolocation.getCurrentPosition(
    (position) => {
      if (settled) return;
      settled = true;
      onPoint({ lng: position.coords.longitude, lat: position.coords.latitude });
    },
    (error) => {
      if (error.code === error.TIMEOUT) fail("timeout");
      else if (error.code === error.PERMISSION_DENIED) fail("denied");
      else fail("unavailable");
    },
    { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS, maximumAge: 30_000 },
  );
}
