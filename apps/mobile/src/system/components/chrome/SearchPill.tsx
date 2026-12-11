import React from 'react';
import { Pressable, StyleProp, StyleSheet, TextInput, View, ViewStyle } from 'react-native';
import Search from 'lucide-react-native/dist/esm/icons/search';
import X from 'lucide-react-native/dist/esm/icons/x';
import { useTheme } from '@/contexts/ThemeContext';

export interface SearchPillProps {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Fixed 46dp pill search field (BitChord SearchField pattern): magnifier
 * submits (enabled only for non-blank text), X clears when text is present.
 */
export const SearchPill: React.FC<SearchPillProps> = ({
  value,
  onChangeText,
  onSubmit,
  placeholder = 'Search',
  autoFocus = false,
  style,
}) => {
  const { currentTheme } = useTheme();
  const canSubmit = value.trim().length > 0;

  const handleSubmit = () => {
    if (canSubmit) onSubmit?.();
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: currentTheme.colors.surface,
          borderColor: currentTheme.colors.borderHairline,
        },
        style,
      ]}
    >
      <Pressable
        onPress={handleSubmit}
        disabled={!canSubmit}
        accessibilityRole="button"
        accessibilityLabel="Search"
        accessibilityState={{ disabled: !canSubmit }}
        hitSlop={8}
        style={styles.iconButton}
      >
        <Search
          size={20}
          color={canSubmit ? currentTheme.colors.text : currentTheme.colors.textMuted}
          opacity={canSubmit ? 1 : 0.55}
        />
      </Pressable>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={handleSubmit}
        placeholder={placeholder}
        placeholderTextColor={currentTheme.colors.textMuted}
        selectionColor={currentTheme.colors.primary}
        style={[styles.input, { color: currentTheme.colors.text }]}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={8}
          style={styles.iconButton}
        >
          <X size={18} color={currentTheme.colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  iconButton: {
    width: 40,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    height: 46,
    fontSize: 15,
    fontWeight: '500',
    paddingVertical: 0,
  },
});
