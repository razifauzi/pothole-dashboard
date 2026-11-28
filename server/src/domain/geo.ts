const METERS_PER_DEGREE = 111_320;

export function headingDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function offsetMeters(lat: number, lng: number, northM: number, eastM: number): { lat: number; lng: number } {
  return {
    lat: lat + northM / METERS_PER_DEGREE,
    lng: lng + eastM / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)),
  };
}

function cellIndex(lat: number, lng: number, cellM: number): [number, number] {
  return [
    Math.floor((lat * METERS_PER_DEGREE) / cellM),
    Math.floor((lng * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)) / cellM),
  ];
}

/**
 * The 3x3 block of grid cells around a point, sorted lexicographically.
 * Two points whose cell indices differ by at most 2 on each axis have overlapping
 * neighbourhoods (at least one shared cell). With 20 m cells that covers points up to
 * ~40 m apart at low/mid latitudes, well beyond the 10 m grouping radius, so locking
 * every cell (in this sorted order) serialises nearby writers without deadlock.
 */
export function neighbourhoodCells(lat: number, lng: number, cellM: number): [number, number][] {
  const [a, b] = cellIndex(lat, lng, cellM);
  const cells: [number, number][] = [];
  for (let da = -1; da <= 1; da++) {
    for (let db = -1; db <= 1; db++) cells.push([a + da, b + db]);
  }
  return cells;
}
