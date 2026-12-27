"use client";

import { motion } from "framer-motion";
import { useId } from "react";

/** A two or three way switch with a marker that slides to the chosen side. */
export function Choice<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
}: {
  label: string;
  name: string;
  value: T;
  options: (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 font-semibold">{label}</legend>
      <div className="flex rounded-xl bg-mist p-1">
        {options.map(([v, text]) => (
          <label
            key={v}
            className={`relative flex-1 rounded-lg py-2 text-center font-semibold transition-colors has-focus-visible:outline-3 has-focus-visible:outline-un ${v === value ? "text-white" : "text-soft hover:text-ink"}`}
          >
            {v === value && (
              <motion.span
                layoutId={id}
                className="absolute inset-0 rounded-lg bg-action"
                transition={{ type: "spring", stiffness: 420, damping: 36 }}
              />
            )}
            <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} className="sr-only" />
            <span className="relative">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
