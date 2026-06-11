import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, FlatList, TouchableOpacity, ActivityIndicator, Alert, Dimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Audio } from 'expo-av';
import { Play, Pause, ChevronLeft, Calendar, User, Briefcase, Building } from 'lucide-react-native';
import { API_URL } from '../_layout';

interface Segment {
  start: number;
  end: number;
  text: string;
}

interface TranscriptData {
  id: string;
  conversation_id: string;
  raw_text: string;
  segments: Segment[];
}

interface ConversationData {
  id: string;
  title: string;
  interviewee_name: string;
  interviewee_role?: string;
  interviewee_company?: string;
  date: string;
  audio_file_path: string;
}

export default function ConversationDetailsScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const flatListRef = useRef<FlatList>(null);

  // Audio state
  const [sound, setSound] = useState<Audio.Sound | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [positionSec, setPositionSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null);

  // Fetch Conversation metadata
  const { data: conversation, isLoading: isConvoLoading } = useQuery<ConversationData>({
    queryKey: ['conversation', id],
    queryFn: async () => {
      const response = await axios.get(`/api/conversations/${id}`);
      return response.data;
    },
  });

  // Fetch Transcript details
  const { data: transcript, isLoading: isTranscriptLoading } = useQuery<TranscriptData>({
    queryKey: ['transcript', id],
    queryFn: async () => {
      const response = await axios.get(`/api/conversations/${id}/transcript`);
      return response.data;
    },
    enabled: !!conversation,
  });

  // Clean up sound on unmount
  useEffect(() => {
    return sound
      ? () => {
          sound.unloadAsync();
        }
      : undefined;
  }, [sound]);

  // Sync active text segment based on audio play progress position
  useEffect(() => {
    if (!transcript?.segments) return;
    
    const index = transcript.segments.findIndex(
      (seg) => positionSec >= seg.start && positionSec <= seg.end
    );

    if (index !== -1 && index !== activeSegmentIndex) {
      setActiveSegmentIndex(index);
      // Auto scroll FlatList to keep highlighted segment in middle of view
      flatListRef.current?.scrollToIndex({
        index,
        animated: true,
        viewPosition: 0.5,
      });
    }
  }, [positionSec, transcript, activeSegmentIndex]);

  const loadAudio = async () => {
    if (!conversation?.audio_file_path) return;
    try {
      // Map local file path back to backend server URL
      const relativePath = conversation.audio_file_path.split('/').pop();
      const audioUrl = `${API_URL}/api/conversations/file/${relativePath}`; // Mock server endpoint or static path

      console.log(`Loading audio from: ${audioUrl}`);
      const { sound: newSound } = await Audio.Sound.createAsync(
        { uri: audioUrl },
        { shouldPlay: false },
        onPlaybackStatusUpdate
      );
      setSound(newSound);
      return newSound;
    } catch (err) {
      Alert.alert('Audio Load Error', 'Could not load the audio recording for playback.');
      console.error(err);
    }
  };

  const onPlaybackStatusUpdate = (status: any) => {
    if (status.isLoaded) {
      setPositionSec(status.positionMillis / 1000);
      setDurationSec(status.durationMillis / 1000 || 0);
      setIsPlaying(status.isPlaying);
    }
  };

  const togglePlayback = async () => {
    let currentSound = sound;
    if (!currentSound) {
      currentSound = await loadAudio();
    }
    if (!currentSound) return;

    if (isPlaying) {
      await currentSound.pauseAsync();
    } else {
      await currentSound.playAsync();
    }
  };

  const skipToTimestamp = async (seconds: number) => {
    let currentSound = sound;
    if (!currentSound) {
      currentSound = await loadAudio();
    }
    if (!currentSound) return;
    await currentSound.setPositionAsync(seconds * 1000);
    if (!isPlaying) {
      await currentSound.playAsync();
    }
  };

  const formatTime = (timeInSec: number) => {
    const mins = Math.floor(timeInSec / 60);
    const secs = Math.floor(timeInSec % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const renderSegmentRow = ({ item, index }: { item: Segment; index: number }) => {
    const isActive = index === activeSegmentIndex;
    return (
      <TouchableOpacity 
        style={[styles.segmentRow, isActive && styles.activeSegmentRow]}
        onPress={() => skipToTimestamp(item.start)}
        activeOpacity={0.7}
      >
        <Text style={[styles.segmentTime, isActive && styles.activeSegmentText]}>
          {formatTime(item.start)}
        </Text>
        <Text style={[styles.segmentText, isActive && styles.activeSegmentText]}>
          {item.text}
        </Text>
      </TouchableOpacity>
    );
  };

  if (isConvoLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator color="#BFFF00" size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* 1. Header Details */}
      <View style={styles.detailsHeader}>
        <Text style={styles.title}>{conversation?.title}</Text>
        
        <View style={styles.metadataCard}>
          <View style={styles.metaLine}>
            <User color="#8E8E93" size={14} style={styles.metaIcon} />
            <Text style={styles.metaText}>{conversation?.interviewee_name}</Text>
          </View>
          {conversation?.interviewee_role && (
            <View style={styles.metaLine}>
              <Briefcase color="#8E8E93" size={14} style={styles.metaIcon} />
              <Text style={styles.metaText}>{conversation.interviewee_role}</Text>
            </View>
          )}
          {conversation?.interviewee_company && (
            <View style={styles.metaLine}>
              <Building color="#8E8E93" size={14} style={styles.metaIcon} />
              <Text style={styles.metaText}>{conversation.interviewee_company}</Text>
            </View>
          )}
          <View style={styles.metaLine}>
            <Calendar color="#8E8E93" size={14} style={styles.metaIcon} />
            <Text style={styles.metaText}>
              {conversation?.date ? new Date(conversation.date).toLocaleDateString() : ''}
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Audio Control Panel */}
      <View style={styles.audioPanel}>
        <View style={styles.progressBarWrapper}>
          <View 
            style={[
              styles.progressBarFill, 
              { width: `${durationSec > 0 ? (positionSec / durationSec) * 100 : 0}%` }
            ]} 
          />
        </View>
        <View style={styles.timeRow}>
          <Text style={styles.timeText}>{formatTime(positionSec)}</Text>
          <Text style={styles.timeText}>{formatTime(durationSec)}</Text>
        </View>

        <View style={styles.controlsRow}>
          <TouchableOpacity style={styles.playButton} onPress={togglePlayback}>
            {isPlaying ? (
              <Pause color="#0D0D0E" fill="#0D0D0E" size={24} />
            ) : (
              <Play color="#0D0D0E" fill="#0D0D0E" size={24} style={{marginLeft: 2}} />
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 3. Scrolling Transcript */}
      <View style={styles.transcriptWrapper}>
        <Text style={styles.transcriptTitle}>Transcript</Text>
        {isTranscriptLoading ? (
          <ActivityIndicator color="#BFFF00" style={{marginTop: 20}} />
        ) : (
          <FlatList
            ref={flatListRef}
            data={transcript?.segments || []}
            renderItem={renderSegmentRow}
            keyExtractor={(item, idx) => idx.toString()}
            contentContainerStyle={styles.transcriptList}
            getItemLayout={(data, index) => (
              { length: 70, offset: 70 * index, index } // Optimization for auto-scrolling
            )}
            ListEmptyComponent={
              <Text style={styles.emptyTranscriptText}>
                No transcript text processed.
              </Text>
            }
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0E',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0D0D0E',
  },
  detailsHeader: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#2C2C2E',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#F1F1F3',
    marginBottom: 12,
  },
  metadataCard: {
    backgroundColor: '#161618',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  metaIcon: {
    marginRight: 8,
  },
  metaText: {
    color: '#F1F1F3',
    fontSize: 14,
  },
  audioPanel: {
    backgroundColor: '#161618',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2C2C2E',
  },
  progressBarWrapper: {
    height: 4,
    backgroundColor: '#2C2C2E',
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#BFFF00',
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  timeText: {
    color: '#8E8E93',
    fontSize: 12,
  },
  controlsRow: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  playButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#BFFF00',
    justifyContent: 'center',
    alignItems: 'center',
  },
  transcriptWrapper: {
    flex: 1,
    padding: 20,
  },
  transcriptTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F1F1F3',
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  transcriptList: {
    paddingBottom: 40,
  },
  segmentRow: {
    flexDirection: 'row',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 6,
    marginBottom: 4,
  },
  activeSegmentRow: {
    backgroundColor: 'rgba(191, 255, 0, 0.08)',
  },
  segmentTime: {
    color: '#8E8E93',
    fontSize: 12,
    fontWeight: '600',
    width: 45,
    marginRight: 10,
  },
  segmentText: {
    color: '#F1F1F3',
    fontSize: 14,
    lineHeight: 20,
    flex: 1,
  },
  activeSegmentText: {
    color: '#BFFF00',
    fontWeight: '600',
  },
  emptyTranscriptText: {
    color: '#8E8E93',
    textAlign: 'center',
    marginTop: 20,
  },
});
