"use client";

import { Mail, Lock, AlertTriangle, Eye, EyeOff, User } from "lucide-react";
import { Input } from "@/components/Input";
import { SubmitHandler, useForm } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import AuthLayout from "../_components/AuthLayout";
import AuthForm from "../_components/AuthForm";
import { useSignUpHandler } from "./_hooks/useSignUpHandler";
import { signupSchema } from "../schemas/signupSchema";
import { RedirectTo } from "../types/types";
import { useEffect, useState } from "react";

export type SignupInputs = {
  fullName: string;
  login: string;
  password: string;
};

const SignupPage = () => {
  const [isShowPassword, setIsShowPassword] = useState(false);
  const { signUpError, signUpSuccess, handleRegister, isSigningUp } = useSignUpHandler();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isLoading, isSubmitting, isValidating },
  } = useForm<SignupInputs>({
    resolver: yupResolver(signupSchema),
    defaultValues: { fullName: "", login: "", password: "" },
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const prefill = new URLSearchParams(window.location.search).get("email");
    if (prefill && prefill.trim()) {
      setValue("login", prefill.trim(), { shouldDirty: true, shouldValidate: false });
    }
  }, [setValue]);

  const fullNameValue = watch("fullName");
  const emailValue = watch("login");
  const passwordValue = watch("password");

  const onSubmit: SubmitHandler<SignupInputs> = (data) => {
    handleRegister(data);
  };

  const isFormBeingSubmitted = isLoading || isSubmitting || isValidating || isSigningUp;

  return (
    <AuthLayout redirectTo={RedirectTo.login}>
      <AuthForm
        buttonLabel="Sign up"
        title="Seconds to sign up!"
        isSubmitting={isFormBeingSubmitted}
        onSubmit={handleSubmit(onSubmit)}
        error={signUpError}
        success={signUpSuccess}
        type="signup">
        <div className="w-full">
          <Input
            {...register("fullName")}
            id="fullName"
            placeholder="John Doe"
            label="Full Name"
            value={fullNameValue}
            className={
              errors.fullName && "border-red-500 hover:border-red-500 focus:border-red-500"
            }>
            <User size={20} color={errors.fullName ? "red" : undefined} className="text-gray-400" />
          </Input>
          {errors.fullName ? (
            <div className="flex flex-row text-red-500 gap-1">
              <AlertTriangle size={14} />
              <p className="first-letter:capitalize text-xs  font-semibold">
                {errors.fullName.message}!
              </p>
            </div>
          ) : (
            <div className="p-2"></div>
          )}
        </div>
        <div className="w-full">
          <Input
            {...register("login")}
            id="login-email"
            placeholder="Enter your work email"
            label="Work Email"
            value={emailValue}
            className={errors.login && "border-red-500 hover:border-red-500 focus:border-red-500"}>
            <Mail size={20} color={errors.login ? "red" : undefined} className="text-gray-400" />
          </Input>
          {errors.login ? (
            <div className="flex flex-row text-red-500 gap-1">
              <AlertTriangle size={14} />
              <p className="first-letter:capitalize text-xs  font-semibold">
                {errors.login.message}!
              </p>
            </div>
          ) : (
            <div className="p-2"></div>
          )}
        </div>
        <div className="w-full">
          <Input
            {...register("password")}
            id="login-password"
            label="Password"
            placeholder="Enter password"
            type={isShowPassword ? "text" : "password"}
            value={passwordValue}
            className={
              errors.password && " border-red-500 hover:border-red-500 focus:border-red-500"
            }>
            <div className="flex flex-row justify-between w-full">
              <Lock size={16} color={errors.password ? "red" : undefined} className="text-gray-500" />
              {isShowPassword ? (
                <EyeOff
                  size={18}
                  className="pointer-events-auto cursor-pointer text-gray-600"
                  onClick={() => setIsShowPassword(false)}
                />
              ) : (
                <Eye
                  size={18}
                  className="pointer-events-auto cursor-pointer text-gray-600"
                  onClick={() => setIsShowPassword(true)}
                />
              )}
            </div>
          </Input>
          {errors.password ? (
            <div className="flex flex-row text-red-500 gap-1">
              <AlertTriangle size={14} />
              <p className="first-letter:capitalize text-xs  font-semibold">
                {errors.password.message}!
              </p>
            </div>
          ) : (
            <div className="p-2"></div>
          )}
        </div>
      </AuthForm>
    </AuthLayout>
  );
};

export default SignupPage;
