/**
 * Les machines de GitHub n'ont pas de carte graphique et vont deux à trois fois moins vite :
 * les essais y sont les mêmes, avec des délais d'attente plus longs.
 */
export const patience = process.env.CI ? 2.5 : 1;
