/** Espaces insécables : « 11,8 m » ou une fin de guillemet ne se coupent pas en bout de ligne. */
export const french = (text: string) =>
  text.replace(/« /g, "«\u00a0").replace(/ (?=[»:;?!%€])/g, "\u00a0").replace(/(\d) (?=m(?:²|ètres?)?(?![\p{L}\d]))/gu, "$1\u00a0");
