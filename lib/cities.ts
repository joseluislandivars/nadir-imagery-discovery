export type TryCity = {
  name: string;
  lng: number;
  lat: number;
};

/** City centers. The empty-state button searches an 8 km box around one of these. */
export const TRY_CITIES: TryCity[] = [
  { name: "San Francisco", lng: -122.4194, lat: 37.7749 },
  { name: "Tokyo", lng: 139.6917, lat: 35.6895 },
  { name: "Delhi", lng: 77.209, lat: 28.6139 },
  { name: "Shanghai", lng: 121.4737, lat: 31.2304 },
  { name: "São Paulo", lng: -46.6333, lat: -23.5505 },
  { name: "Mexico City", lng: -99.1332, lat: 19.4326 },
  { name: "Cairo", lng: 31.2357, lat: 30.0444 },
  { name: "Mumbai", lng: 72.8777, lat: 19.076 },
  { name: "Beijing", lng: 116.4074, lat: 39.9042 },
  { name: "Dhaka", lng: 90.4125, lat: 23.8103 },
  { name: "Osaka", lng: 135.5023, lat: 34.6937 },
  { name: "New York", lng: -74.006, lat: 40.7128 },
  { name: "Karachi", lng: 67.0011, lat: 24.8607 },
  { name: "Buenos Aires", lng: -58.3816, lat: -34.6037 },
  { name: "Istanbul", lng: 28.9784, lat: 41.0082 },
  { name: "Kolkata", lng: 88.3639, lat: 22.5726 },
  { name: "Lagos", lng: 3.3792, lat: 6.5244 },
  { name: "Manila", lng: 120.9842, lat: 14.5995 },
  { name: "Rio de Janeiro", lng: -43.1729, lat: -22.9068 },
  { name: "Moscow", lng: 37.6173, lat: 55.7558 },
  { name: "Paris", lng: 2.3522, lat: 48.8566 },
  { name: "London", lng: -0.1278, lat: 51.5074 },
  { name: "Bogotá", lng: -74.0721, lat: 4.711 },
  { name: "Lima", lng: -77.0428, lat: -12.0464 },
  { name: "Jakarta", lng: 106.8456, lat: -6.2088 },
  { name: "Seoul", lng: 126.978, lat: 37.5665 },
  { name: "Bangkok", lng: 100.5018, lat: 13.7563 },
  { name: "Nairobi", lng: 36.8219, lat: -1.2921 },
  { name: "Sydney", lng: 151.2093, lat: -33.8688 },
  { name: "Johannesburg", lng: 28.0473, lat: -26.2041 },
  { name: "Santa Cruz de la Sierra", lng: -63.1821, lat: -17.7833 },
];

export function pickTryCity(random: () => number = Math.random): TryCity {
  const index = Math.min(TRY_CITIES.length - 1, Math.max(0, Math.floor(random() * TRY_CITIES.length)));
  return TRY_CITIES[index] ?? TRY_CITIES[0];
}
