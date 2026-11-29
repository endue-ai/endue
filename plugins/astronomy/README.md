# Solar system

`endue.astronomy` is an offline Desk plugin. Run `just dev` and choose **Explore the solar system**.
The `endue.astronomy.open` command opens the same window. English and Korean are included.

- Start at real time, pause, reverse, or play from ¼× to one Julian year per second. Jump to a Gregorian UTC time, a Korean lunar date (including leap months), or a solar term in 1800–2050.
- Enlarge a solar or planetary observation, browse all nine portraits and inspect the image at its native pixel size. [Image sources and credits](OBSERVATIONS.md) document the observing dates, filters and color processing.
- Select an orbit, browse a host's moons, or search English/Korean names and provisional designations. Open a single-object JPL SBDB JSON file to add another elliptical orbit for the life of the window.
- Compare all calendars supported by the installed ICU, including Korean Dangi, with Julian, ISO week dates and the Maya Long Count (GMT 584283). Dates use the chosen IANA zone. A Korean lunar jump opens at noon in Seoul. ICU supplies its historical conversion conventions.
- Compare civil time, UTC, approximate GMST, Unix seconds, JD, MJD, GPS, TAI and TT. The last three require a covered instant in the [IERS leap-second table](https://hpiers.obspm.fr/iers/bul/bulc/Leap_Second.dat) and GPS starts in 1980. The POSIX clock omits leap-second labels.
- Read the Moon's approximate illumination and all [24 solar terms](https://www.hko.gov.hk/en/gts/time/24solarterms.htm). Low-order solar and lunar longitude series from Meeus, *Astronomical Algorithms*, chapters 25 and 47, locate each apparent-longitude crossing numerically.

## Catalog and orbital model

The bundled snapshot has 1,449 bodies including all eight planets, five dwarf planets, Halley, and 955 planetary and small-body moons. New discoveries require a data update.

- The eight planets use [JPL Table 1](https://ssd.jpl.nasa.gov/planets/approx_pos.html), with the Earth–Moon barycenter representing Earth.
- Planetary moons use [JPL mean elements](https://ssd.jpl.nasa.gov/sats/elem/) and [discovery designations](https://ssd.jpl.nasa.gov/sats/discovery.html). Duplicate ephemerides share a catalog entry.
- Minor-planet and comet elements come from the [SBDB query](https://ssd-api.jpl.nasa.gov/doc/sbdb_query.html) and [single-object API](https://ssd-api.jpl.nasa.gov/doc/sbdb.html). Companions come from [JPL's confirmed small-body satellites](https://ssd.jpl.nasa.gov/sb/sats.html).
- Hi‘iaka and Namaka use [Ragozzine and Brown's fit](https://thesis.caltech.edu/2224/5/05ragozzine_haumeasats.pdf), table 4.2. Dysnomia uses [Holler et al.](https://ntrs.nasa.gov/citations/20210012932), table 2.
- The diagram solves Kepler's equation in each source plane. Orbit spacing and marker sizes are schematic. Fixed satellite and small-body elements omit perturbations and drift away from their epochs. Entries without a complete orbit remain searchable and identify their host.

## Test

`pnpm exec vitest run plugins/astronomy` · `just test-e2e astronomy.spec.ts`
