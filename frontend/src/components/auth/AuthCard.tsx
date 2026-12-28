import { SitePage } from "@/components/site/SitePage";
import { FormCard, type FormCardProps } from "./FormCard";

/** A page with one card: signing in, signing up and setting up. */
export const AuthCard = (props: FormCardProps) => (
  <SitePage>
    <FormCard {...props} />
  </SitePage>
);
