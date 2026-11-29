export const operators = ["Saad", "Ayman", "Wael"];
export function operationActor(headers: Headers, ownerId?: string) {
  const email = headers
    .get("oai-authenticated-user-email")
    ?.trim()
    .toLowerCase();
  if (
    email === "sahennane@gmail.com" ||
    (ownerId && headers.get("oai-authenticated-user-id") === ownerId)
  )
    return "Saad";
  if (email === "ayman.amezgar@gmail.com") return "Ayman";
  if (email === "tazzitwael@gmail.com") return "Wael";
  return null;
}
