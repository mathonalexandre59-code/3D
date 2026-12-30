const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
const time = new Intl.DateTimeFormat("fr-FR", { timeStyle: "short", timeZone: "Europe/Paris" });

/** « 30 déc. 2026 » */
export const formatDate = (iso: string) => day.format(new Date(iso));

/** « 30 déc. 2026 à 11:42 » — heure de Paris, sur le serveur comme dans le navigateur. */
export const formatDateTime = (iso: string) => {
  const date = new Date(iso);
  return `${day.format(date)} à ${time.format(date)}`;
};
