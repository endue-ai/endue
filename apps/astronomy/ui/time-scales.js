import { jd } from "./clock.js";

// Effective UTC midnights (MJD) for TAI − UTC = 10 through 37 s, IERS Bulletin C 72.
// Discrete UTC seconds use the browser's POSIX clock, which cannot represent 23:59:60.
const leaps = [
  41317, 41499, 41683, 42048, 42413, 42778, 43144, 43509, 43874, 44239, 44786, 45151, 45516, 46247,
  47161, 47892, 48257, 48804, 49169, 49534, 50083, 50630, 51179, 53736, 54832, 56109, 57204, 57754,
];
export function atomicTimes(ms) {
  const mjd = jd(ms) - 2400000.5;
  if (mjd < leaps[0] || ms >= Date.UTC(2027, 5, 28)) return null;
  const offset = 9 + leaps.filter((day) => mjd >= day).length;
  const iso = (ms) => new Date(ms).toISOString().replace("T", " ").slice(0, -1);
  return {
    tai: iso(ms + offset * 1000),
    tt: iso(ms + offset * 1000 + 32184),
    gps: ms >= Date.UTC(1980, 0, 6) ? iso(ms + (offset - 19) * 1000) : null,
  };
}
