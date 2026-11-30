export const LOCATION_TIMEOUT_MS = 15_000;

export type LocationPoint = { lng: number; lat: number };

export function locationFailureMessage(kind: "unsupported" | "timeout"): string {
  if (kind === "unsupported") return "This browser does not share location. Draw an area or type a place instead.";
  return "Finding your location timed out. Try again, or draw an area or type a place.";
}

type PermissionStatusLike = { state: "granted" | "denied" | "prompt" };

type LocationSources = {
  geolocation?: Geolocation | null;
  permissions?: { query: (descriptor: { name: "geolocation" }) => Promise<PermissionStatusLike> } | null;
};

/**
 * Call this directly from the location button's click handler.
 * getCurrentPosition has to run in that same turn or Safari will not show its prompt.
 * The permission query is started first. A denied or unavailable result leaves the map unchanged.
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
    if (kind === "timeout") onError(locationFailureMessage("timeout"));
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
