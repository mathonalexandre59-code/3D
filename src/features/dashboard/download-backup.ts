/** Le serveur répond par un fichier « à télécharger » : la page affichée ne change pas. */
export function downloadBackup(projectId: string | null) {
  const link = document.createElement("a");
  link.href = projectId === null ? "/api/sauvegarde" : `/api/sauvegarde?projet=${projectId}`;
  link.click();
}
