import { createFileRoute } from '@tanstack/react-router'
import { WizardPage } from '@/features/planning/wizard/wizard-page'

export const Route = createFileRoute('/planning/new')({ component: WizardPage })
