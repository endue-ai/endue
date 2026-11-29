// What macOS gives an ordinary program, one reader a command: its program by full path, its
// arguments, and how its output becomes readings. Each is one shot, changes nothing and needs no
// higher rights. `nvidia-smi` stays by name, its path differing by OS. Output that is not there or
// not in the known layout (undefined, or empty) is missing in the platform's sentence; the power and
// the thermal state are left out instead.
import { missing, REASONS } from "./reading.js";

/**
 * @typedef {import("./reading.js").Reading} Reading
 * @typedef {import("./reading.js").Readings} Readings
 * @typedef {{ code: number, stdout: string, stderr: string }} Output
 * @typedef {{ program: string, args: (subject?: number) => string[] }} Reader
 */

const MIB = 1024 ** 2;
/** @type {Record<string, number>} */
const UNITS = { K: 1024, M: MIB, G: 1024 ** 3, T: 1024 ** 4 };
/** The OS's own levels of memory pressure. @type {Record<string, string>} */
const LEVELS = { 1: "normal", 2: "warning", 4: "critical" };

/** @param {Output | undefined} out */
const textOf = (out) => (out?.code === 0 ? out.stdout : "");
/** The program ran and said there is nothing. @param {Output | undefined} out */
const nothing = (out) => out?.code === 1 && !out.stdout.trim() && !out.stderr.trim();

/**
 * A number the output holds as a reading, else missing for `reason`.
 * @param {string | undefined} text @param {string} reason @param {string} unit @param {string} source
 * @param {number} at @param {number} [scale]
 * @returns {Reading}
 */
function numberOf(text, reason, unit, source, at, scale = 1) {
  const value = Number(text) * scale;
  if (!text?.trim() || !Number.isFinite(value) || value < 0) return missing(reason);
  return { value, unit, source, at };
}

/** @param {string} value @param {string} source @param {number} at @returns {Reading} */
const state = (value, source, at) => ({ value, unit: "state", source, at });

const PAGES = ["vm.page_free_count", "vm.page_purgeable_count", "vm.page_pageable_external_count"];
const PRESSURE = "kern.memorystatus_vm_pressure_level";
const IOREG = "/usr/sbin/ioreg IOAccelerator";

export const READERS = Object.freeze({
  /** A process's memory, by its pid. */
  process: {
    program: "/bin/ps",
    args: (/** @type {number | undefined} */ pid) => ["-o", "pid=,rss=", "-p", String(pid)],
    /** @param {Output | undefined} out @param {number} at @param {number} pid @returns {Reading} */
    read(out, at, pid) {
      if (nothing(out)) return missing(REASONS.ended);
      const row = /^\s*(\d+)\s+(\d+)\s*$/.exec(textOf(out));
      const rss = row && Number(row[1]) === pid ? row[2] : undefined;
      return numberOf(rss, REASONS.memory, "bytes", `/bin/ps, pid ${pid}`, at, 1024);
    },
  },

  /**
   * The process that listens on a port. An ordinary lsof lists this person's processes alone, so when
   * the server answers and nothing is listed, its process is another person's.
   */
  holder: {
    program: "/usr/sbin/lsof",
    args: (/** @type {number | undefined} */ port) => [
      "-nP",
      `-iTCP:${port}`,
      "-sTCP:LISTEN",
      "-Fpn",
    ],
    /** @param {Output | undefined} out @param {string} host @param {number} port @returns {{ pid: number } | import("./reading.js").Missing} */
    read(out, host, port) {
      if (nothing(out)) return missing(REASONS.process);
      /** @type {{ pid: number, rank: number }[]} */
      const found = [];
      let pid = 0;
      for (const line of textOf(out).split("\n")) {
        if (/^p\d+$/.test(line)) pid = Number(line.slice(1));
        else if (pid && line.startsWith("n") && line.endsWith(`:${port}`)) {
          const address = line.slice(1, -`:${port}`.length);
          found.push({ pid, rank: address === host ? 0 : address === "*" ? 1 : 2 });
        }
      }
      found.sort((a, b) => a.rank - b.rank);
      return found[0] ? { pid: found[0].pid } : missing(REASONS.memory);
    },
  },

  /** The computer's memory: its pressure, what is free or can be freed at once, and the swap used. */
  memory: {
    program: "/usr/sbin/sysctl",
    args: () => [PRESSURE, "vm.swapusage", ...PAGES, "vm.pagesize"],
    /** @param {Output | undefined} out @param {number} at @returns {Readings} */
    read(out, at) {
      // A counter this system does not have makes sysctl exit 1; it still prints the others.
      const lines = (out?.stdout ?? "").split("\n").map((line) => line.split(": "));
      const get = (/** @type {string} */ name) =>
        lines.find(([found]) => found === name)?.[1]?.trim();
      const level = LEVELS[get(PRESSURE) ?? ""];
      const [size, ...pages] = ["vm.pagesize", ...PAGES].map(get);
      const free = pages.reduce((sum, count) => sum + Number(count || Number.NaN), 0);
      const swap = /\bused = ([\d.]+)([KMGT])/.exec(get("vm.swapusage") ?? "");
      const sysctl = "/usr/sbin/sysctl";
      return {
        pressure: level ? state(level, `${sysctl} ${PRESSURE}`, at) : missing(REASONS.pressure),
        free: numberOf(
          String(free),
          REASONS.free,
          "bytes",
          `${sysctl} ${PAGES.join(" + ")}`,
          at,
          Number(size || Number.NaN),
        ),
        swap: numberOf(
          swap?.[1],
          REASONS.swap,
          "bytes",
          `${sysctl} vm.swapusage`,
          at,
          UNITS[swap?.[2] ?? ""],
        ),
      };
    },
  },

  /** GPU use and memory, of the busiest GPU. */
  gpu: {
    program: "/usr/sbin/ioreg",
    args: () => ["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"],
    /** @param {Output | undefined} out @param {number} at @returns {Readings} */
    read(out, at) {
      const gpus = textOf(out)
        .split("\n")
        .filter((line) => line.includes('"PerformanceStatistics"'))
        .map((line) => ({
          use: /"Device Utilization %"=(\d+)/.exec(line)?.[1],
          memory: /"In use system memory"=(\d+)/.exec(line)?.[1],
        }));
      return gpuOf(gpus, 1, `${IOREG} Device Utilization %`, `${IOREG} In use system memory`, at);
    },
  },

  nvidia: {
    program: "nvidia-smi",
    args: () => ["--query-gpu=utilization.gpu,memory.used", "--format=csv,noheader,nounits"],
    /** @param {Output | undefined} out @param {number} at @returns {Readings} */
    read(out, at) {
      const gpus = textOf(out)
        .split("\n")
        .map((line) => line.split(",").map((part) => part.trim()))
        .filter((parts) => parts.length === 2)
        .map(([use, memory]) => ({ use, memory }));
      return gpuOf(gpus, MIB, "nvidia-smi utilization.gpu", "nvidia-smi memory.used", at);
    },
  },

  power: {
    program: "/usr/bin/pmset",
    args: () => ["-g", "batt"],
    /** @param {Output | undefined} out @param {number} at @returns {Readings} */
    read(out, at) {
      const from = /^Now drawing from '(AC|Battery|UPS) Power'/m.exec(textOf(out))?.[1];
      return from ? { power: state(from.toLowerCase(), "/usr/bin/pmset -g batt", at) } : {};
    },
  },

  thermal: {
    program: "/usr/bin/pmset",
    args: () => ["-g", "therm"],
    /** @param {Output | undefined} out @param {number} at @returns {Readings} */
    read(out, at) {
      const text = textOf(out);
      const limits = [...text.matchAll(/CPU_(?:Speed|Scheduler)_Limit\s*=\s*(\d+)/g)];
      const level = Number(/thermal warning level\s*=\s*(\d+)/i.exec(text)?.[1] ?? 0);
      // 255 is the OS's word for a level it does not know.
      const found = limits.some((m) => Number(m[1]) < 100)
        ? "throttled"
        : level > 0 && level !== 255
          ? "warning"
          : /^Note: No thermal warning level/m.test(text)
            ? "none"
            : undefined;
      return found ? { thermal: state(found, "/usr/bin/pmset -g therm", at) } : {};
    },
  },
});

/**
 * @param {{ use?: string, memory?: string }[]} gpus @param {number} scale
 * @param {string} useSource @param {string} memorySource @param {number} at @returns {Readings}
 */
function gpuOf(gpus, scale, useSource, memorySource, at) {
  const rank = (/** @type {{ use?: string }} */ gpu) => Number(gpu.use) || 0;
  const [busiest] = [...gpus].sort((a, b) => rank(b) - rank(a));
  return {
    gpu: numberOf(busiest?.use, REASONS.gpu, "%", useSource, at),
    gpuMemory: numberOf(busiest?.memory, REASONS.gpu, "bytes", memorySource, at, scale),
  };
}

/** The programs by full path, which a person allows once. */
export const PROGRAMS = Object.freeze([
  ...new Set(
    Object.values(READERS)
      .map((reader) => reader.program)
      .filter((program) => program.startsWith("/")),
  ),
]);
