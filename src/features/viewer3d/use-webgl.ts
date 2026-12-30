import { useSyncExternalStore } from "react";

let webglSupport: boolean | undefined;
const hasWebgl = () => (webglSupport ??= Boolean(document.createElement("canvas").getContext("webgl2")));
const noSubscription = () => () => {};

/** Le navigateur sait-il afficher la 3D ? `null` tant que la page n'est pas prête. */
export const useWebgl = () => useSyncExternalStore(noSubscription, hasWebgl, () => null);
