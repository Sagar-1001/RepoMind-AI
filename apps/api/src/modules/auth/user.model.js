import { Schema, model } from 'mongoose';

const userSchema = new Schema(
  {
    githubId: { type: Number, required: true, unique: true },
    login: { type: String, required: true },
    name: String,
    email: String,
    avatarUrl: String,
    // select:false means it is never returned unless explicitly requested
    encryptedAccessToken: { type: String, required: true, select: false },
  },
  { timestamps: true },
);

export const User = model('User', userSchema);