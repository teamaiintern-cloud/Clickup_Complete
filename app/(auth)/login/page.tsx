"use client";

import { SubmitHandler, useForm } from "react-hook-form";
import AuthLayout from "../_components/AuthLayout";
import { yupResolver } from "@hookform/resolvers/yup";
import AuthForm from "../_components/AuthForm";
import { Input } from "@/components/Input";
import { Mail, Lock, AlertTriangle, Eye, EyeOff } from "lucide-react";
import useLoginHandler from "./_hooks/useLoginHandler";
import { RedirectTo } from "../types/types";
import { loginSchema } from "../schemas/loginSchema";
import { useState } from "react";

export type LoginInputs = {
  login: string;
  password: string;
};

const LoginPage = () => {
  const [isShowPassword, setIsShowPassword] = useState(false);
  const { loginError, handleLogin, isLoggingIn } = useLoginHandler();

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting, isValidating },
  } = useForm<LoginInputs>({
    resolver: yupResolver(loginSchema),
    defaultValues: { login: "", password: "" },
  });

  const onSubmit: SubmitHandler<LoginInputs> = (data) => {
    handleLogin(data);
  };

  const isFormBeingSubmitted = isSubmitting || isValidating || isLoggingIn;

  const loginValue = watch("login");
  const passwordValue = watch("password");

  return (
    <AuthLayout redirectTo={RedirectTo.signup}>
      <AuthForm
        buttonLabel="Log in"
        isSubmitting={isFormBeingSubmitted}
        onSubmit={handleSubmit(onSubmit)}
        error={loginError}
        title="Welcome back!"
        type="login">
        <div className="w-full">
          <Input
            {...register("login")}
            id="login"
            placeholder="Enter your work email"
            label="Work Email"
            value={loginValue}
            className={`${
              errors.login && "border-red-500 hover:border-red-500 focus:border-red-500"
            }`}>
            <Mail
              size={20}
              color={errors.login ? "red" : undefined}
              className="text-gray-400"
            />
          </Input>
          {errors.login ? (
            <div className="flex flex-row text-red-500 gap-1 items-center">
              <AlertTriangle size={14} />
              <p className="first-letter:capitalize text-xs font-semibold">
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
            id="password"
            label="Password"
            placeholder="Enter password"
            type={isShowPassword ? "text" : "password"}
            value={passwordValue}
            className={`
              ${errors.password && "border-red-500 hover:border-red-500 focus:border-red-500"}
            `}>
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
              <p className="first-letter:capitalize text-xs font-semibold">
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

export default LoginPage;
