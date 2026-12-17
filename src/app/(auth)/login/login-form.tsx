"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Envelope, Eye, EyeSlash, Lock, SignIn } from "@phosphor-icons/react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { loginFailureMessage } from "@/lib/auth-client-errors";

const loginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: LoginValues) {
    setFormError(null);
    try {
      const result = await authClient.signIn.email({
        email: values.email,
        password: values.password,
      });
      if (result.error) {
        const err = loginFailureMessage(result.error);
        setFormError(err);
        toast.error(err);
        return;
      }
      toast.success("Authentication successful");
      let mustChangePassword = false;
      try {
        const session = await authClient.getSession();
        mustChangePassword = Boolean(
          (session.data?.user as { mustChangePassword?: boolean } | undefined)
            ?.mustChangePassword,
        );
      } catch {
        mustChangePassword = false;
      }
      window.location.replace(mustChangePassword ? "/settings/profile" : "/inventory");
    } catch (error) {
      const err = loginFailureMessage(error);
      setFormError(err);
      toast.error(err);
    }
  }

  return (
    <form
      className="mt-8"
      method="post"
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      aria-labelledby="login-title"
    >
      <div>
        <Label htmlFor="email" className="mb-1.5 text-[13px] text-text-secondary">
          Email
        </Label>
        <div className="relative">
          <Envelope
            weight="light"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <Input
            id="email"
            type="email"
            autoComplete="email"
            autoFocus
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
            placeholder="you@sardarsmall.com"
            className="h-10 pr-3 pl-9.5"
            {...register("email")}
          />
        </div>
        {errors.email ? (
          <p id="email-error" className="mt-1.5 text-[12.5px] text-bad" role="alert">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <div className="mt-5">
        <Label htmlFor="password" className="mb-1.5 text-[13px] text-text-secondary">
          Password
        </Label>
        <div className="relative">
          <Lock
            weight="light"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "password-error" : undefined}
            className="h-10 pr-10 pl-9.5"
            {...register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((visible) => !visible)}
            className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            aria-label={showPassword ? "Hide characters" : "Show characters"}
          >
            {showPassword ? (
              <EyeSlash weight="light" className="size-4" aria-hidden="true" />
            ) : (
              <Eye weight="light" className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {errors.password ? (
          <p id="password-error" className="mt-1.5 text-[12.5px] text-bad" role="alert">
            {errors.password.message}
          </p>
        ) : null}
      </div>

      <p className="mt-3 text-right text-[12px] text-muted">
        Forgot password? Contact your administrator.
      </p>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        loading={isSubmitting}
        leftIcon={<SignIn weight="light" className="size-4" aria-hidden="true" />}
        className="mt-5 w-full"
      >
        {isSubmitting ? "Signing in…" : "Sign In"}
      </Button>

      {formError ? (
        <p className="mt-3 text-[12.5px] text-bad" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="mt-7 border-t border-line pt-4 text-center">
        <p className="text-[12px] text-ink-faint">Authorized personnel only</p>
      </div>
    </form>
  );
}
