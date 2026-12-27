import type * as React from "react";

import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "@gloss/dashboard";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
	return (
		<InputPrimitive
			className={cn(
				"h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1 text-base placeholder:text-muted-foreground hover:border-soft disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive md:text-body",
				className
			)}
			data-slot="input"
			type={type}
			{...props}
		/>
	);
}

export { Input };
