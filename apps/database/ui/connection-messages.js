// What the connections' form and footer say of a connection that opened or closed.
import { formatDuration } from "./format.js";
import { t } from "./strings/index.js";

/** @param {number} ms @param {string} version */
export const connectedIn = (ms, version) =>
  t("manage.connectedIn", { time: formatDuration(ms), version });

/** @param {import("./engines/common.js").Connection} conn @param {boolean} remembered */
export function disconnectedMessage(conn, remembered) {
  const { name } = conn;
  if (conn.engine === "postgresql")
    return t(remembered ? "manage.disconnectedSessionsKept" : "manage.disconnectedSessions", {
      name,
    });
  return t(remembered ? "manage.disconnectedKept" : "manage.disconnected", { name });
}
