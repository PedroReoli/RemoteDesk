import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select } from './ui/select'

const variants = ['neutral', 'success', 'warning', 'danger', 'info'] as const

export function DesignSystem() {
  if (!import.meta.env.DEV) return null
  return <div className="space-y-5" aria-labelledby="design-system-title">
    <Card>
      <CardHeader><CardTitle id="design-system-title">Design System</CardTitle><CardDescription>Componentes reais do produto. Esta galeria existe somente em desenvolvimento.</CardDescription></CardHeader>
      <CardContent className="space-y-6">
        <section aria-labelledby="buttons-title" className="space-y-3"><h2 id="buttons-title" className="font-semibold">Ações</h2><div className="flex flex-wrap gap-3"><Button>Primária</Button><Button variant="secondary">Secundária</Button><Button variant="outline">Contorno</Button><Button variant="ghost">Discreta</Button><Button variant="danger">Destrutiva</Button><Button disabled>Indisponível</Button></div></section>
        <section aria-labelledby="badges-title" className="space-y-3"><h2 id="badges-title" className="font-semibold">Estados</h2><div className="flex flex-wrap gap-2">{variants.map((variant) => <Badge key={variant} variant={variant}>{variant}</Badge>)}</div></section>
        <section aria-labelledby="fields-title" className="space-y-3"><h2 id="fields-title" className="font-semibold">Campos</h2><div className="grid gap-4 md:grid-cols-2"><Label htmlFor="ds-input">Identificador<Input id="ds-input" placeholder="request-id" /></Label><Label htmlFor="ds-select">Permissão<Select id="ds-select" defaultValue="VIEW"><option value="VIEW">Somente visualização</option><option value="CONTROL">Visualização e controle</option></Select></Label><Label className="flex items-center gap-2"><Checkbox />Confirmo os dados apresentados.</Label></div></section>
      </CardContent>
    </Card>
    <div className="grid gap-3 md:grid-cols-2"><Alert variant="info">Informação operacional.</Alert><Alert variant="success">Operação confirmada.</Alert><Alert variant="warning">Ação exige atenção.</Alert><Alert variant="danger">Operação bloqueada.</Alert></div>
  </div>
}
