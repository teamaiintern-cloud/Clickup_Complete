"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import useLoginWithGoogle from "../login/_hooks/useLoginWithGoogle";

function GoogleLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
      />
    </svg>
  );
}

const LogInWithGoogle = () => {
  const { handleLoginWithGoogle, error } = useLoginWithGoogle();
  return (
    <div className="w-full">
      <button
        onClick={handleLoginWithGoogle}
        className="relative flex flex-row items-center justify-center bg-transparent border border-gray-300 rounded-md font-medium w-full p-2 hover:bg-gray-100 text-gray-700"
        type="button"
      >
        <GoogleLogo className="absolute left-4" />
        <p className="flex justify-center">Continue with Google</p>
      </button>
      {error && (
        <div className="flex flex-row text-red-500 gap-1 items-center mt-1">
          <AlertTriangle size={14} />
          <p className="text-xs font-semibold">{error}</p>
        </div>
      )}
    </div>
  );
};

export default LogInWithGoogle;
