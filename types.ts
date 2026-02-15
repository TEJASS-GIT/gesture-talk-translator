
export interface SignFrame {
  type: 'word' | 'letter';
  content: string;
  imageUrl?: string;
  description?: string;
}

export interface TranslationResult {
  originalText: string;
  englishTranslation: string;
  aslGloss: string;
  sequence: SignFrame[];
}

export interface ASLResponse {
  gloss: string;
  isCommonPhrase: boolean;
  englishTranslation: string;
}
