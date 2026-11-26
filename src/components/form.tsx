import { createFormHook, createFormHookContexts, useStore } from '@tanstack/react-form'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'

// Radix Select cannot hold an empty-string value.
const EMPTY = '__empty'

export const { fieldContext, formContext, useFieldContext, useFormContext } = createFormHookContexts()

function useFieldErrors() {
  const field = useFieldContext<unknown>()
  const submitted = useStore(field.form.store, (s) => s.submissionAttempts > 0)
  const show = field.state.meta.isTouched || submitted
  const errors = show ? field.state.meta.errors.map((e) => (typeof e === 'string' ? { message: e } : (e as { message?: string }))) : []
  return { field, errors, invalid: errors.length > 0 }
}

interface BaseProps {
  label: ReactNode
  description?: ReactNode
  className?: string
}

function TextField({ label, description, className, ...input }: BaseProps & Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'onBlur' | 'name'>) {
  const { field, errors, invalid } = useFieldErrors()
  return (
    <Field data-invalid={invalid} className={className}>
      <FieldLabel htmlFor={field.name}>{label}</FieldLabel>
      <Input
        id={field.name}
        name={field.name}
        value={(field.state.value as string | number | undefined) ?? ''}
        onChange={(e) => field.handleChange(e.target.value)}
        onBlur={field.handleBlur}
        aria-invalid={invalid}
        {...input}
      />
      {description && <FieldDescription>{description}</FieldDescription>}
      <FieldError errors={errors} />
    </Field>
  )
}

function TextareaField({ label, description, className, ...input }: BaseProps & Omit<React.ComponentProps<typeof Textarea>, 'value' | 'onChange' | 'onBlur' | 'name'>) {
  const { field, errors, invalid } = useFieldErrors()
  return (
    <Field data-invalid={invalid} className={className}>
      <FieldLabel htmlFor={field.name}>{label}</FieldLabel>
      <Textarea
        id={field.name}
        name={field.name}
        value={(field.state.value as string | undefined) ?? ''}
        onChange={(e) => field.handleChange(e.target.value)}
        onBlur={field.handleBlur}
        aria-invalid={invalid}
        {...input}
      />
      {description && <FieldDescription>{description}</FieldDescription>}
      <FieldError errors={errors} />
    </Field>
  )
}

function SelectField({
  label,
  description,
  className,
  options,
  placeholder,
}: BaseProps & { options: { value: string; label: ReactNode }[]; placeholder?: string }) {
  const { field, errors, invalid } = useFieldErrors()
  return (
    <Field data-invalid={invalid} className={className}>
      <FieldLabel htmlFor={field.name}>{label}</FieldLabel>
      <Select
        // An empty value shows the placeholder, unless one of the options is the empty value itself.
        value={String(field.state.value ?? '') || (options.some((o) => o.value === '') ? EMPTY : '')}
        onValueChange={(v) => field.handleChange(v === EMPTY ? '' : v)}
      >
        <SelectTrigger id={field.name} aria-invalid={invalid} onBlur={field.handleBlur} className="w-full">
          <SelectValue placeholder={placeholder ?? 'Select…'} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value || EMPTY}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {description && <FieldDescription>{description}</FieldDescription>}
      <FieldError errors={errors} />
    </Field>
  )
}

function SubmitButton({ children, className }: { children: ReactNode; className?: string }) {
  const form = useFormContext()
  const isSubmitting = useStore(form.store, (s) => s.isSubmitting)
  return (
    <Button type="submit" disabled={isSubmitting} className={className}>
      {isSubmitting && <Spinner />}
      {children}
    </Button>
  )
}

export const { useAppForm, withForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { TextField, TextareaField, SelectField },
  formComponents: { SubmitButton },
})
