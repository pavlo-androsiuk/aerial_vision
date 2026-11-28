import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, EmptyState, Header, IconButton, Screen, TextField, Txt } from '../components/ui';
import { useEditor } from '../stores/editor';
import { useT } from '../i18n';
import { colors, space } from '../theme';

/** Pronunciation dictionary: captions keep the written word, the voice reads the replacement. */
export default function Pronunciation() {
  const t = useT();
  const { dictionary, setDictionary } = useEditor();
  const [term, setTerm] = useState('');
  const [replacement, setReplacement] = useState('');

  const add = () => {
    if (!term.trim() || !replacement.trim()) return;
    setDictionary([...dictionary.filter((d) => d.term.toLowerCase() !== term.trim().toLowerCase()), { term: term.trim(), replacement: replacement.trim() }]);
    setTerm('');
    setReplacement('');
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={t('pron.title')} />
      <Txt color={colors.muted} style={{ marginBottom: space(4) }}>{t('pron.body')}</Txt>
      <Card>
        <TextField label={t('pron.term')} value={term} onChangeText={setTerm} placeholder="WHO, iPhone, Kyiv…" />
        <TextField label={t('pron.replacement')} value={replacement} onChangeText={setReplacement} placeholder="dablju ejcz ou" onSubmitEditing={add} />
        <Button title={t('pron.add')} icon="add" onPress={add} disabled={!term.trim() || !replacement.trim()} />
      </Card>
      <View style={{ marginTop: space(5), gap: space(2) }}>
        {dictionary.length === 0 ? <EmptyState icon="chatbubble-ellipses-outline" title={t('pron.title')} /> : null}
        {dictionary.map((d) => (
          <Card key={d.term} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
            <View style={{ flex: 1 }}>
              <Txt variant="heading">{d.term}</Txt>
              <Txt variant="label">→ {d.replacement}</Txt>
            </View>
            <IconButton icon="trash-outline" label={t('common.delete')} onPress={() => setDictionary(dictionary.filter((x) => x.term !== d.term))} />
          </Card>
        ))}
      </View>
      <Txt variant="caption" style={{ marginTop: space(5) }}>
        {t('pron.tip')}: {'{'}NATO|na-to{'}'} · [pause:1.5s] · *słowo*
      </Txt>
    </Screen>
  );
}
