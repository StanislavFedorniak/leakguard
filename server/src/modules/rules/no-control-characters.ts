/** Also keeps NUL away, which PostgreSQL refuses with an error. */
export const NO_CONTROL_CHARACTERS = /^\P{Cc}*$/u;
