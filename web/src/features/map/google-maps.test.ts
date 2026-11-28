import { expect, it } from "vitest";
import { googleMapsUrl } from "./google-maps";

it("builds a Google Maps directions link to the pothole", () => {
  expect(googleMapsUrl(3.139, 101.6869)).toBe("https://www.google.com/maps/dir/?api=1&destination=3.139%2C101.6869");
});
