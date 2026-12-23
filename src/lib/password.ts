/** Reglas mínimas de contraseña. Devuelve el motivo del rechazo o null si es aceptable. */
export function passwordProblem(password: string, username = ""): string | null {
  if (password.length < 10) return "La contraseña debe tener al menos 10 caracteres.";
  if (password.length > 100) return "La contraseña es demasiado larga (máximo 100 caracteres).";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use letras y al menos un número.";
  const p = password.toLowerCase();
  if (username && p.includes(username.toLowerCase())) return "La contraseña no puede contener el nombre de usuario.";
  // Claves de arranque que estuvieron publicadas en la documentación.
  if (p.includes("adonai2026") || p.includes("password") || p.includes("1234567890")) return "Esa contraseña es demasiado previsible. Elija otra.";
  return null;
}
