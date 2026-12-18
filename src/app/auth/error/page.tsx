"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

const errorMessages: Record<string, string> = {
  Configuration: "There is a problem with the server configuration.",
  AccessDenied: "You do not have permission to sign in.",
  Verification: "The verification link may have expired or already been used.",
  OAuthSignin: "Error in constructing an authorization URL.",
  OAuthCallback: "Error in handling the response from the OAuth provider.",
  OAuthCreateAccount: "Could not create OAuth provider user in the database.",
  EmailCreateAccount: "Could not create email provider user in the database.",
  Callback: "Error in the OAuth callback handler route.",
  OAuthAccountNotLinked: "This email is already associated with another account.",
  EmailSignin: "The email could not be sent.",
  CredentialsSignin: "The email or password you entered is incorrect.",
  SessionRequired: "Please sign in to access this page.",
  Default: "An error occurred during authentication.",
};

function AuthErrorContent() {
  const searchParams = useSearchParams();
  const error = searchParams.get("error") || "Default";
  const errorMessage = errorMessages[error] || errorMessages.Default;

  return (
    <>
      <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
        <p className="font-medium">Error: {error}</p>
        <p className="mt-2">{errorMessage}</p>
      </div>

      <div className="space-y-4">
        <Link
          href="/auth/signin"
          className="ui-button ui-button-primary w-full"
        >
          Try signing in again
        </Link>
        <Link
          href="/"
          className="ui-button ui-button-secondary w-full"
        >
          Go back home
        </Link>
      </div>
    </>
  );
}

function LoadingFallback() {
  return (
    <div className="text-center text-gray-500">
      Loading...
    </div>
  );
}

export default function AuthError() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 py-12 px-4 sm:px-6 lg:px-8">
      <div className="ui-card w-full max-w-md space-y-6 border-t-4 border-t-primary p-5 sm:p-8 text-center">
        <div>
          <Link href="/" className="block">
            <h1 className="text-3xl font-bold text-orange-600">Fantasy Failball</h1>
          </Link>
          <h2 className="mt-6 text-2xl font-bold text-gray-900 dark:text-gray-100">
            Authentication Error
          </h2>
        </div>

        <Suspense fallback={<LoadingFallback />}>
          <AuthErrorContent />
        </Suspense>
      </div>
    </div>
  );
}
