"use client";

import { Suspense } from "react";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import AuthForm from "@/components/AuthForm";
import { safeAuthReturn } from "@/lib/authReturn";

function SignInForm() {
  const searchParams = useSearchParams();
  const callbackUrl = safeAuthReturn(searchParams.get("callbackUrl"));
  const error = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setLoading(true);

    try {
      const result = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        callbackUrl,
        redirect: false,
      });

      if (!result?.ok || result.error) {
        setFormError("Invalid email or password");
      } else {
        window.location.href = callbackUrl;
      }
    } catch {
      setFormError("An error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (searchParams.get("mode") === "signup") {
    return <AuthForm initialSignUp callbackUrl={callbackUrl} />;
  }

  return (
    <>
      <h2 className="mt-6 text-center text-2xl font-bold text-gray-900 dark:text-gray-100">
        Sign in to your account
      </h2>
      {(error || formError) && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded">
          {error === "CredentialsSignin"
            ? "Invalid email or password"
            : formError || "An error occurred"}
        </div>
      )}

      <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
        <div className="space-y-3">
          <div>
            <label htmlFor="email" className="sr-only">
              Email address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="ui-input"
              placeholder="Email address"
            />
          </div>
          <div>
            <label htmlFor="password" className="sr-only">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="ui-input"
              placeholder="Password"
            />
          </div>
        </div>

        <div className="flex items-center justify-end">
          <Link
            href="/auth/forgot-password"
            className="text-sm font-medium text-orange-600 hover:text-orange-500"
          >
            Forgot your password?
          </Link>
        </div>

        <div>
          <button
            type="submit"
            disabled={loading}
            className="ui-button ui-button-primary w-full"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </div>

        <div className="text-center text-sm">
          <span className="text-gray-600 dark:text-gray-400">
            Don&apos;t have an account?{" "}
          </span>
          <Link
            href={`/auth/signin?${new URLSearchParams({ mode: "signup", callbackUrl })}`}
            className="font-medium text-orange-600 hover:text-orange-500"
          >
            Sign up
          </Link>
        </div>
      </form>
    </>
  );
}

function LoadingFallback() {
  return (
    <div className="mt-8 text-center text-gray-500">
      Loading...
    </div>
  );
}

export default function SignIn() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 py-12 px-4 sm:px-6 lg:px-8">
      <div className="ui-card w-full max-w-md space-y-6 border-t-4 border-t-primary p-5 sm:p-8">
        <div>
          <Link href="/" className="block text-center">
            <h1 className="text-3xl font-bold text-orange-600">Fantasy Failball</h1>
          </Link>
        </div>

        <Suspense fallback={<LoadingFallback />}>
          <SignInForm />
        </Suspense>
      </div>
    </div>
  );
}
