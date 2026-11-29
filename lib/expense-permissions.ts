export function canDeleteExpense(headers: Headers, ownerId?: string) {
  const email = headers
    .get("oai-authenticated-user-email")
    ?.trim()
    .toLowerCase();
  return (
    email === "tazzitwael@gmail.com" ||
    email === "sahennane@gmail.com" ||
    !!(ownerId && headers.get("oai-authenticated-user-id") === ownerId)
  );
}
