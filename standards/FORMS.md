# Forms

## Forms

On web, use React Hook Form with Zod via `zodResolver`. In the mobile app, hold form state in the screen's ViewModel and validate with the shared Kotlin validators in `commonMain`, returning a typed error per field. Prevent repeat submissions while pending. On failure, preserve input and show errors beside the affected fields. Use `.form.tsx`, `.form.cy.tsx`, `.types.tsx` and `index.tsx` for mWeb forms, and `<Name>Form.kt` (composable), `<Name>FormState.kt` (state and validation) and `<Name>FormTest.kt` for mobile forms. Source validation patterns from the common module for validation patterns (TypeScript and Kotlin, kept in step) and add and test new patterns there first.

