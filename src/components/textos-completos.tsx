import {NextIntlClientProvider} from 'next-intl';
import {getMessages} from 'next-intl/server';
/** Panel, administración y vistas previas usan textos que las páginas públicas no cargan: aquí se envían todos. */
export async function TextosCompletos({children}:{children:React.ReactNode}){
 return <NextIntlClientProvider messages={await getMessages()}>{children}</NextIntlClientProvider>;
}
