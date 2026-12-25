// What a path says by itself: the file's name, its folder and what kind of file it is.

/** The file name at the end of a path. */
export const nameOf = (/** @type {string} */ path) => path.slice(path.lastIndexOf("/") + 1);

/** The folder a file is in. */
export const folderOf = (/** @type {string} */ path) => {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? path : path.slice(0, slash);
};

export const isMarkdown = (/** @type {string} */ path) => /\.(md|markdown)$/iu.test(path);

/** A picture a page can draw. */
export const isPicture = (/** @type {string} */ path) =>
  /\.(avif|bmp|gif|ico|jpe?g|png|svg|webp)$/iu.test(path);
