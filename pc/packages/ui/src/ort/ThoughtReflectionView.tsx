import React from "react";

export interface ThoughtReflectionViewProps {
  reflectionText: string;
  className?: string;
}

export const ThoughtReflectionView: React.FC<ThoughtReflectionViewProps> = ({
  reflectionText,
  className = "",
}) => {
  if (!reflectionText.trim()) return null;

  return (
    <div
      className={`border-l-2 border-primary pl-3 py-1.5 my-2.5 bg-background-subtle/30 rounded-r ${className}`}
      aria-label="Ort Thought Reflection"
    >
      <div className="font-mono text-ui-xs uppercase tracking-wider text-primary mb-1 select-none">
        [// ORT REFLECTION]
      </div>
      <p className="font-serif italic text-ui-base text-foreground-subtle leading-relaxed">
        {reflectionText}
      </p>
    </div>
  );
};
