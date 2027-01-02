/**
 * Creates a reviewer's account, or sets a new password and signs them out everywhere.
 * Sign-up is closed on the site, so this is the only way in.
 * @param {{ $context: Promise<any> }} auth
 * @param {string} email
 * @param {string} password
 * @returns {Promise<"created" | "updated">}
 */
export async function setReviewer(auth, email, password) {
  const { internalAdapter, password: passwords } = await auth.$context;
  const address = email.trim().toLowerCase();
  const hash = await passwords.hash(password);
  const found = await internalAdapter.findUserByEmail(address, { includeAccounts: true });
  if (found?.accounts?.some(({ providerId }) => providerId === "credential")) {
    await internalAdapter.updatePassword(found.user.id, hash);
    await internalAdapter.deleteUserSessions(found.user.id);
    return "updated";
  }
  const user = found?.user ?? (await internalAdapter.createUser({ email: address, name: "Reviewer", emailVerified: true }));
  await internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
  return "created";
}
