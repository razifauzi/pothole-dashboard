/** Opens turn-by-turn directions in the Google Maps app (mobile) or website. */
export function googleMapsUrl(lat: number, lng: number): string {
  const params = new URLSearchParams({ api: "1", destination: `${lat},${lng}` });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
