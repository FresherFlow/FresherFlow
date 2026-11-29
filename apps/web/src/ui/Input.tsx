import * as React from "react";
import { Input as UiInput } from "@ui-sdk/react/input";
import { cn } from "@/ui/cn";

/**
 * Material Design Compliant Input
 *
 * HARD RULES:
 * - min-height: 3rem (48px) - Material Design minimum
 * - font-size: 1rem (16px) on mobile - prevents iOS Safari zooming the page
 *   when a field is focused; desktop drops to 14px (12px for search)
 * - padding: standardized, no arbitrary values
 * - All inputs MUST use this component
 */

/**
 * Surface + typography treatments owned by this primitive.
 *
 * - `search`: the compact search field used in the category header bars. Its
 *   card surface and shape already come from the base classes; only the xs type
 *   is added here (call sites keep the height/layout classes).
 * - `searchGlow`: same as `search`, plus the soft focus glow used by the govt
 *   header search row.
 * - `form`: the standard app form field. Placeholder tracking returns to normal
 *   (the base reserves `tracking-widest` for search placeholders) and the
 *   focused border takes the primary tint over a 200ms transition.
 * - `mono`: same surface as `form`, plus the monospaced bold type used for
 *   handles the user has to read character by character.
 * - `inline`: the borderless editor used inside table cells and other dense
 *   rows. The surface and border only appear on hover/focus, so the field does
 *   not compete with the row around it.
 */
const inputVariants = {
    default: "",
    search: "text-base sm:text-xs",
    searchGlow:
        "text-base sm:text-xs shadow-xs focus:bg-background focus:ring-2 focus:ring-ring/30 transition-shadow duration-150 ease-out",
    form: "placeholder:tracking-normal focus:border-primary/60 duration-200",
    /** One-time-passcode entry: centred, wide digit tracking. */
    otp: "text-center tracking-[0.4em] placeholder:tracking-normal focus:border-primary/60 duration-200",
    mono: "placeholder:tracking-normal focus:border-primary/60 duration-200 font-mono font-bold",
    inline:
        "border-transparent bg-transparent hover:bg-input/30 focus-visible:bg-background",
} as const;

export type InputVariant = keyof typeof inputVariants;

export type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
    /** Surface + typography treatment. Defaults to `default`. */
    variant?: InputVariant;
    /**
     * Drop the primitive's own surface and border when the input sits inside
     * another control's chrome (for example a filter toolbar's search row).
     * Orthogonal to `variant` so the search typography still applies.
     */
    bare?: boolean;
};

const Input = React.forwardRef<HTMLInputElement, InputProps>(
    ({ className, type, variant = "default", bare = false, ...props }, ref) => {
        return (
            <UiInput
                {...(props as unknown as React.ComponentProps<typeof UiInput>)}
                type={type}
                className={cn(
                    "flex h-11 w-full rounded-xl border border-border bg-card px-4 py-2 text-base sm:text-sm",
                    "placeholder:text-muted-foreground/60 placeholder:tracking-widest focus:placeholder:opacity-0",
                    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40",
                    "disabled:cursor-not-allowed disabled:opacity-50",
                    "transition-all",
                    inputVariants[variant],
                    bare && "border-0 bg-transparent",
                    className
                )}
                ref={ref}
            />
        );
    }
);
Input.displayName = "Input";

export { Input };
